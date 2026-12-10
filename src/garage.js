import './garage.css';
import { GARAGE_CATALOG, DEFAULT_GARAGE_LOOK, readGarageLook, saveGarageLook, validateGarageLook } from './scene/garage-state.js';
export { readGarageLook, DEFAULT_GARAGE_LOOK } from './scene/garage-state.js';

/** Optional, local-only editor. onApply receives a fresh cosmetic DTO, never race state.
 * mountGarage(host, { onApply: look => scene.setPlayerLook(look) });
 * Call open() from a button; close()/dispose() release the preview context and all GPU resources.
 */
export function mountGarage(container, { onApply = () => {}, storage, initialLook, reducedMotion } = {}) {
  if (!container?.append) throw new TypeError('Garage needs a DOM container');
  let applied = validateGarageLook(initialLook) || readGarageLook(storage), draft = { ...applied };
  let preview, disposed = false, generation = 0, returnFocus;
  const lifetime = new AbortController();
  const dialog = document.createElement('dialog'); dialog.className = 'garage'; dialog.setAttribute('aria-label', 'AF-01 Garage');
  dialog.innerHTML = `<header class="garage-head"><div><p class="garage-eyebrow">AF STUDIO / LOCAL COSMETICS</p><h2>AF-01 Garage</h2></div><button type="button" class="garage-close" aria-label="Close garage">×</button></header>
    <div class="garage-body"><section class="garage-stage" aria-label="Vehicle preview"><div class="garage-preview"></div><p class="garage-model-label">AF-01 <span>ENDURANCE PROTOTYPE</span></p>
    <div class="garage-views" aria-label="Preview views">${['front', 'rear', 'side'].map(view => `<button type="button" data-view="${view}" aria-pressed="${view === 'front'}">${view[0].toUpperCase() + view.slice(1)} view</button>`).join('')}</div><p class="garage-preview-note">Static studio lighting · choose a view</p></section>
    <div class="garage-options">${Object.entries(GARAGE_CATALOG).map(([key, choices]) => `<fieldset><legend>${({paint:'Paint', livery:'Livery / marks', number:'Race number', rims:'Rims'})[key]}</legend><div class="garage-choices garage-${key}">${choices.map(item => `<button type="button" data-choice="${key}" data-value="${item.id}" aria-pressed="false">${key === 'paint' ? `<i aria-hidden="true" style="--swatch:${item.color}"></i>` : ''}<span>${item.label}${item.detail ? `<small>${item.detail}</small>` : ''}</span></button>`).join('')}</div></fieldset>`).join('')}
    <p class="garage-boundary">Your car, on this device only. Number is a body marking; competitive seat, rules and results stay unchanged.</p></div></div>
    <footer class="garage-foot"><p class="garage-status" role="status" aria-live="polite"></p><div><button type="button" data-reset>Reset look</button><button type="button" class="garage-apply">Apply look</button></div></footer>`;
  container.append(dialog);
  const stage = dialog.querySelector('.garage-preview'), status = dialog.querySelector('.garage-status');
  function sync() {
    for (const button of dialog.querySelectorAll('[data-choice]')) button.setAttribute('aria-pressed', String(draft[button.dataset.choice] === button.dataset.value));
    preview?.setLook(draft);
  }
  function release() { generation++; preview?.dispose(); preview = undefined; stage.replaceChildren(); }
  function fallback() {
    preview?.dispose(); preview = undefined;
    stage.innerHTML = '<div class="garage-fallback"><span aria-hidden="true">AF / 01</span><p>3D preview unavailable.</p><small>You can still choose and apply a look.</small></div>';
    stage.dataset.preview = 'unavailable';
  }
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = [...dialog.querySelectorAll('button:not(:disabled)')];
    const first = buttons[0], last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }, { signal: lifetime.signal });
  dialog.addEventListener('close', () => { release(); returnFocus?.focus?.(); }, { signal: lifetime.signal });
  dialog.querySelector('.garage-close').addEventListener('click', () => dialog.close(), { signal: lifetime.signal });
  dialog.addEventListener('click', event => {
    const choice = event.target.closest('[data-choice]');
    if (choice) { draft = { ...draft, [choice.dataset.choice]: choice.dataset.value }; sync(); status.textContent = 'Preview only · Apply to keep this look.'; }
    const view = event.target.closest('[data-view]');
    if (view) {
      preview?.setView(view.dataset.view);
      for (const button of dialog.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button === view));
    }
  }, { signal: lifetime.signal });
  dialog.querySelector('[data-reset]').addEventListener('click', () => { draft = { ...DEFAULT_GARAGE_LOOK }; sync(); status.textContent = 'Default look previewed · Apply to keep it.'; }, { signal: lifetime.signal });
  dialog.querySelector('.garage-apply').addEventListener('click', () => {
    const look = validateGarageLook(draft); if (!look) return;
    // Apply first: a failed integrator cannot produce a misleading saved-success notice.
    try { onApply({ ...look }); }
    catch { status.textContent = 'Could not apply this look. Your saved look is unchanged.'; return; }
    applied = { ...look };
    status.textContent = saveGarageLook(look, storage) ? 'Saved on this device · ready for your next run.' : 'Applied for this session. Device storage is unavailable.';
  }, { signal: lifetime.signal });
  return {
    async open() {
      if (disposed || dialog.open) return;
      draft = { ...applied }; status.textContent = 'Cosmetics only · nothing is uploaded.'; sync();
      for (const button of dialog.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === 'front'));
      returnFocus = document.activeElement; dialog.showModal(); dialog.querySelector('.garage-close').focus();
      const token = ++generation;
      const canvas = document.createElement('canvas'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'AF-01 with the selected paint, livery, number and rims');
      stage.replaceChildren(canvas); stage.dataset.preview = 'loading';
      try {
        const { createGaragePreview } = await import('./scene/garage-preview.js');
        if (disposed || !dialog.open || token !== generation) return;
        preview = createGaragePreview(canvas, { look: draft, reducedMotion: reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          onStatus(state) { if (disposed || token !== generation) return; stage.dataset.preview = state; if (state === 'unavailable') fallback(); } });
      } catch { if (!disposed && dialog.open && token === generation) fallback(); }
    },
    close() { if (dialog.open) dialog.close(); },
    getLook() { return { ...applied }; },
    getDiagnostics() { return preview?.getDiagnostics() || null; },
    dispose() {
      if (disposed) return; disposed = true;
      if (dialog.open) dialog.close(); release(); lifetime.abort(); dialog.remove();
    },
  };
}
