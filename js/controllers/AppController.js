import { StorageService } from '../services/StorageService.js';
import { EventService } from '../services/EventService.js';
import { NotificationService } from '../services/NotificationService.js';
import { PlaceAutocompleteService } from '../services/PlaceAutocompleteService.js';
import { UnifiedTransitEtaService } from '../services/UnifiedTransitEtaService.js';
import { SettingsService } from '../services/SettingsService.js';
import { EventListView } from '../ui/EventListView.js';
import { EventFormView } from '../ui/EventFormView.js';
import { EventDetailView } from '../ui/EventDetailView.js';
import { SettingsView } from '../ui/SettingsView.js';
import { LoadingView } from '../ui/LoadingView.js';

export class AppController {
  constructor(root) {
    this.root = root;

    const storage = new StorageService();
    this.settingsService = new SettingsService(storage);
    this.settingsService.applyToDocument();

    // React to system theme changes when mode is "system"
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
        if (this.settingsService.get('themeMode') === 'system') {
          this.settingsService.applyToDocument();
        }
      });
    }

    const notificationService = new NotificationService({ settingsService: this.settingsService });
    this.autocompleteService = new PlaceAutocompleteService();
    const etaService = new UnifiedTransitEtaService();

    this.eventService = new EventService({
      storage,
      etaService,
      notificationService,
      settingsService: this.settingsService,
    });
    this.notificationService = notificationService;

    // 詳情頁實時班次輪詢（靜態托管也能做，只要頁面開著）
    this._detailTimer = null;
    this._detailEventId = null;
    this._detailView?._stopChipTicker?.();
    this._detailView = null;
    this._pollingEtas = false;
  }

  async start() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((e) => console.warn(e));
    }

    await this.notificationService.ensurePermission();
    this._showList();

    setInterval(() => {
      if (document.hidden) return;
      this._autoRefresh();
    }, 15 * 60 * 1000);
  }

  _stopDetailPolling() {
    if (this._detailTimer) {
      clearInterval(this._detailTimer);
      this._detailTimer = null;
    }
    this._detailEventId = null;
    this._detailView = null;
    document.removeEventListener('visibilitychange', this._onVisibilityForDetail);
  }

  _startDetailPolling(id) {
    if (this._detailTimer) clearInterval(this._detailTimer);
    this._detailEventId = id;
    // 30 秒一次：只重抓實時班次，不重新規劃路網
    this._detailTimer = setInterval(() => {
      if (document.hidden) return;
      this._pollDetailEtas();
    }, 30 * 1000);
    // 回到前景立即刷新一次，避免背景期間的空白
    document.addEventListener('visibilitychange', this._onVisibilityForDetail);
  }

  _onVisibilityForDetail = () => {
    if (!document.hidden && this._detailEventId) this._pollDetailEtas();
  };

  async _pollDetailEtas() {
    const id = this._detailEventId;
    if (!id || this._pollingEtas) return;
    this._pollingEtas = true;
    try {
      const result = await this.eventService.refreshEtas(id);
      if (!result || this._detailEventId !== id || !this._detailView) return;
      this._detailView.applyLiveUpdate(result.event);
    } catch (e) {
      console.warn('[etaPoll]', e);
    } finally {
      this._pollingEtas = false;
    }
  }

  _showList() {
    this._stopDetailPolling();
    const view = new EventListView({
      onAdd: () => this._showForm(),
      onSelect: (id) => this._showDetail(id),
      onOpenSettings: () => this._showSettings(),
    });
    LoadingView.hideDimmer();
    this.root.innerHTML = view.render(this.eventService.list());
    view.bind(this.root);
  }

  _showSettings() {
    this._stopDetailPolling();
    const view = new SettingsView({
      settingsService: this.settingsService,
      onBack: () => this._showList(),
      onSave: () => {
        this.settingsService.applyToDocument();
        this._showList();
      },
    });
    LoadingView.hideDimmer();
    this.root.innerHTML = view.render();
    view.bind(this.root);
  }

  _showForm() {
    this._stopDetailPolling();
    const view = new EventFormView({
      settingsService: this.settingsService,
      onCancel: () => this._showList(),
      onSubmit: async (input, { onProgress } = {}) => {
        await this.eventService.createEvent({ ...input, onProgress });
        this._showList();
      },
    });
    this.root.innerHTML = view.render();
    view.bind(this.root, this.autocompleteService);
  }

  _showDetail(id) {
    this._stopDetailPolling();
    const event = this.eventService.getById(id);
    if (!event) return this._showList();

    const view = new EventDetailView({
      onBack: () => this._showList(),
      onDelete: async () => {
        if (confirm(`刪除「${event.title}」？`)) {
          await this.eventService.deleteEvent(id);
          this._showList();
        }
      },
      onRefresh: async () => {
        this._showLoadingOverlay('bars', '正在更新港鐵與九巴實時班次…');
        await this.eventService.refreshEvent(id);
        this._showDetail(id);
      },
      onSelectItinerary: async (itId) => {
        this._showLoadingOverlay('orbit', '正在套用選定路線…');
        await this.eventService.selectItinerary(id, itId);
        this._showDetail(id);
      },
      onUpdateRemarks: (itId, text) => {
        this.eventService.updateRemarks(id, itId, text);
        this._showDetail(id);
      },
      onToggleNotification: async (itId, enabled) => {
        await this.eventService.toggleItineraryNotification(id, itId, enabled);
        this._showDetail(id);
      },
      onUpdateTime: async (newTime) => {
        this._showLoadingOverlay('orbit', '正在重新計算最遲出發時間…');
        await this.eventService.updateTargetArrival(id, newTime);
        this._showDetail(id);
      },
      onUpdateEventDetails: async (details) => {
        this._showLoadingOverlay('orbit', '正在更新行程與路徑資訊…');
        await this.eventService.updateEventDetails(id, details);
        this._showDetail(id);
      },
      onSaveUserPath: (baseItId, edits) => {
        const result = this.eventService.saveUserPath(id, baseItId, edits, {
          labelSuffix: '（自訂）',
          select: true,
        });
        if (result?.saved) {
          this._showDetail(id);
        }
      },
    });
    LoadingView.hideDimmer();
    this.root.innerHTML = view.render(event);
    view.bind(this.root);
    this._detailView = view;
    this._startDetailPolling(id);
  }

  _showLoadingOverlay(variant, message) {
    LoadingView.showDimmer(variant, message);
  }

  async _autoRefresh() {
    const events = this.eventService.list();
    const upcoming = events.filter((e) => e.targetArrival > new Date());
    for (const e of upcoming) {
      try {
        // 輕量刷新：背景只更新實時班次，避免每次都全量重規劃
        await this.eventService.refreshEtas(e.id);
      } catch (err) {
        console.warn('[autoRefresh]', err);
      }
    }
    if (this._detailView && this._detailEventId) {
      const fresh = this.eventService.getById(this._detailEventId);
      if (fresh) this._detailView.applyLiveUpdate(fresh);
    }
  }
}
