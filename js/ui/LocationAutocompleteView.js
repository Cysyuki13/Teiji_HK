import { LoadingView } from './LoadingView.js';

export class LocationAutocompleteView {
  constructor({ onSelect, onClear, placeholder = '搜尋香港地圖地點、大廈或車站…', idPrefix = 'loc' }) {
    this.onSelect = onSelect;
    this.onClear = onClear;
    this.placeholder = placeholder;
    this.idPrefix = idPrefix;
    this._timer = null;
  }

  render(initialValue = '') {
    return `
      <div class="autocomplete-wrap" data-autocomplete="${this.idPrefix}">
        <input
          class="autocomplete-input"
          type="text"
          placeholder="${this.placeholder}"
          value="${this._esc(initialValue)}"
          autocomplete="off"
        />
        <div class="autocomplete-list" hidden></div>
      </div>
    `;
  }

  bind(root, autocompleteService) {
    const wrap = root.querySelector(`[data-autocomplete="${this.idPrefix}"]`);
    if (!wrap) return;
    const input = wrap.querySelector('.autocomplete-input');
    const list = wrap.querySelector('.autocomplete-list');
    let seq = 0;

    input.addEventListener('input', () => {
      clearTimeout(this._timer);
      this.onClear?.();
      const q = input.value.trim();
      const my = (seq += 1);
      if (!q) {
        list.hidden = true;
        return;
      }

      // 本地庫同步出結果（車站／地標／站點），不用等網路
      const local = autocompleteService.searchLocal(q, { limit: 8 });
      if (local.length) {
        this._renderList(list, local);
      } else {
        list.innerHTML = `<div class="autocomplete-status">${LoadingView.render('bars', '搜尋地點中…', {
          compact: true,
        })}</div>`;
      }
      list.hidden = false;

      this._timer = setTimeout(async () => {
        const results = await autocompleteService.search(q, {
          limit: 12,
          onUpdate: (partial) => {
            if (my !== seq || !partial.length) return;
            this._renderList(list, partial);
            list.hidden = false;
          },
        });
        if (my !== seq) return;
        if (!results.length) {
          list.innerHTML =
            '<div class="autocomplete-status">找不到相符地點，請嘗試更具體的名稱（例如「街道 + 門牌號」或大廈名稱）</div>';
          return;
        }
        this._renderList(list, results);
      }, 180);
    });

    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.hidden = true;
      }, 240);
    });
  }

  /** 結果列表（含來源標籤）；每次更新重新綁定點選 */
  _renderList(list, results) {
    const badgeMap = {
      landmark: 'LM',
      hkdb: 'DB',
      als: 'ALS',
      hkgeo: 'GEO',
      photon: 'OSM',
      osm: 'OSM',
      mtr: 'MTR',
      kmb: 'BM',
    };

    list.innerHTML = results
      .map(
        (loc, i) => `
              <div class="autocomplete-item" data-idx="${i}">
                <div class="autocomplete-body">
                  <div class="autocomplete-name">${this._esc(loc.name)}</div>
                  ${loc.address ? `<div class="autocomplete-sub">${this._esc(loc.address)}</div>` : ''}
                </div>
                <span class="card-badge">${badgeMap[loc.source] ?? '·'}</span>
              </div>
            `
      )
      .join('');

    list.querySelectorAll('.autocomplete-item').forEach((el) => {
      el.addEventListener('mousedown', (e) => e.preventDefault()); // 避免先 blur 收起清單
      el.addEventListener('click', () => {
        const loc = results[Number(el.dataset.idx)];
        const input = list.parentElement.querySelector('.autocomplete-input');
        if (input) input.value = loc.name;
        list.hidden = true;
        this.onSelect(loc);
      });
    });
  }

  setValue(root, text) {
    const wrap = root.querySelector(`[data-autocomplete="${this.idPrefix}"]`);
    const input = wrap?.querySelector('.autocomplete-input');
    if (input) input.value = text;
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
}
//(註：內容由 AI 生成)
