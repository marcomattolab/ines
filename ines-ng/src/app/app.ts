import { Component, signal, inject, OnInit, computed, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { StatusBarComponent } from './components/status-bar/status-bar.component';
import { AssistantTabComponent } from './components/assistant-tab/assistant-tab.component';
import { KnowledgeTabComponent } from './components/knowledge-tab/knowledge-tab.component';
import { CodeTabComponent } from './components/code-tab/code-tab.component';
import { LabsTabComponent } from './components/labs-tab/labs-tab.component';
import { LearningTabComponent } from './components/learning-tab/learning-tab.component';
import { DidatticaTabComponent } from './components/didattica-tab/didattica-tab.component';
import { LoaderOverlayComponent } from './components/loader-overlay/loader-overlay.component';
import { InfoModalComponent } from './components/info-modal/info-modal.component';
import { MeetingTabComponent } from './components/meeting-tab/meeting-tab.component';
import { TranslateTabComponent } from './components/translate-tab/translate-tab.component';
import { CertificationsTabComponent } from './components/certifications/certifications-tab.component';
import { DocumentStudioTabComponent } from './components/document-studio-tab/document-studio-tab.component';
import { TodoTabComponent } from './components/todo-tab/todo-tab.component';
import { TradingTabComponent } from './components/trading-tab/trading-tab.component';
import { ToastService } from './core/services/toast.service';
import { LlmService } from './core/services/llm.service';
import { SettingsService } from './core/services/settings.service';
import { VoiceAssistantService } from './core/services/voice-assistant.service';
import { TodoService } from './core/services/todo.service';
import { SecondBrainService } from './core/services/second-brain.service';
import { I18nService } from './core/services/i18n.service';
import { PrivacyService } from './core/services/privacy.service';
import { SpeechService } from './core/services/speech.service';

export type Tab =
  | 'assistant'
  | 'knowledge'
  | 'todo'
  | 'meeting'
  | 'translate'
  | 'code'
  | 'learning'
  | 'didattica'
  | 'certifications'
  | 'documents'
  | 'trading'
  | 'labs';

export type TabCategory = 'productivity' | 'dev' | 'vision';
export type WorkspaceFilter = 'all' | 'productivity' | 'dev' | 'vision';

export interface TabDef {
  id: Tab;
  icon: string;
  label: string;
  labelIt: string;
  color: string;
  category: TabCategory;
  categoryLabel: string;
  categoryLabelIt: string;
  description: string;
  descriptionIt: string;
  keywords: string[];
  dividerBefore?: boolean;
}

export interface PaletteItem {
  id: string;
  type: 'tab' | 'quick-action' | 'system';
  title: string;
  subtitle?: string;
  category: string;
  icon: string;
  color?: string;
  shortcut?: string;
  action: () => void | Promise<void>;
}

const TABS: TabDef[] = [
  // Productivity & Workspace
  {
    id: 'assistant',
    icon: 'smart_toy',
    label: 'Assistant',
    labelIt: 'Assistente',
    color: 'var(--tab-chat)',
    category: 'productivity',
    categoryLabel: 'Productivity',
    categoryLabelIt: 'Produttività',
    description: 'On-device AI chat & voice assistant',
    descriptionIt: 'Chat e assistente vocale on-device',
    keywords: ['assistant', 'chat', 'voice', 'voce', 'ai', 'gemma', 'conversazione', 'messaggi'],
  },
  {
    id: 'knowledge',
    icon: 'psychology',
    label: 'Knowledge',
    labelIt: 'Conoscenza',
    color: 'var(--tab-brain)',
    category: 'productivity',
    categoryLabel: 'Productivity',
    categoryLabelIt: 'Produttività',
    description: 'Second Brain, notes, documents & semantic memory',
    descriptionIt: 'Second Brain, note, documenti e memoria semantica',
    keywords: ['knowledge', 'brain', 'notes', 'note', 'memoria', 'appunti', 'rag', 'documenti'],
  },
  {
    id: 'todo',
    icon: 'check-square',
    label: 'Todo',
    labelIt: 'Attività',
    color: 'var(--tab-todo)',
    category: 'productivity',
    categoryLabel: 'Productivity',
    categoryLabelIt: 'Produttività',
    description: 'Tasks, to-do list & reminders',
    descriptionIt: 'Task, lista cose da fare e promemoria',
    keywords: ['todo', 'task', 'tasks', 'reminders', 'promemoria', 'compiti', 'activities'],
  },
  {
    id: 'meeting',
    icon: 'mic',
    label: 'Meeting',
    labelIt: 'Riunioni',
    color: 'var(--tab-meeting)',
    category: 'productivity',
    categoryLabel: 'Productivity',
    categoryLabelIt: 'Produttività',
    description: 'Meeting transcription & automatic summary',
    descriptionIt: 'Trascrizione e riepilogo automatico delle riunioni',
    keywords: ['meeting', 'audio', 'riunione', 'verbale', 'transcription', 'trascrizione'],
  },
  {
    id: 'translate',
    icon: 'languages',
    label: 'Translate',
    labelIt: 'Traduci',
    color: 'var(--tab-translate)',
    category: 'productivity',
    categoryLabel: 'Productivity',
    categoryLabelIt: 'Produttività',
    description: 'On-device instant multilingual translator',
    descriptionIt: 'Traduttore multilingue istantaneo on-device',
    keywords: ['translate', 'traduttore', 'languages', 'lingue', 'english', 'italian'],
  },
  {
    id: 'trading',
    icon: 'candlestick_chart',
    label: 'Trading',
    labelIt: 'Trading',
    color: 'var(--tab-trading)',
    category: 'productivity',
    categoryLabel: 'Productivity',
    categoryLabelIt: 'Produttività',
    description: 'Paper trading session: BTC, stocks & portfolio',
    descriptionIt: 'Sessione di paper trading: BTC, azioni e portafoglio',
    keywords: [
      'trading',
      'session',
      'sessione',
      'btc',
      'bitcoin',
      'crypto',
      'stocks',
      'azioni',
      'investments',
      'investimenti',
      'portfolio',
      'portafoglio',
      'borsa',
      'paper',
    ],
  },

  // Development & Studio
  {
    id: 'code',
    icon: 'code',
    label: 'Code',
    labelIt: 'Codice',
    color: 'var(--tab-coding)',
    category: 'dev',
    categoryLabel: 'Dev & Studio',
    categoryLabelIt: 'Sviluppo & Studio',
    description: 'Code assistant, DevAgent & agent catalog',
    descriptionIt: 'Assistente codice, DevAgent e catalogo agenti',
    keywords: ['code', 'coding', 'devagent', 'agents', 'programming', 'automation', 'typescript'],
  },
  {
    id: 'learning',
    icon: 'school',
    label: 'Learning',
    labelIt: 'Apprendimento',
    color: 'var(--tab-learning)',
    category: 'dev',
    categoryLabel: 'Dev & Studio',
    categoryLabelIt: 'Sviluppo & Studio',
    description: 'Quizzes, flashcards, slides & study tools',
    descriptionIt: 'Quiz, flashcard, slide e strumenti di studio',
    keywords: ['learning', 'study', 'quiz', 'flashcard', 'slides', 'apprendimento', 'studio'],
  },
  {
    id: 'didattica',
    icon: 'cast_for_education',
    label: 'Teaching',
    labelIt: 'Didattica',
    color: 'var(--tab-didattica)',
    category: 'dev',
    categoryLabel: 'Dev & Studio',
    categoryLabelIt: 'Sviluppo & Studio',
    description: 'Subjects, classes, lesson plans, exercises & teaching material',
    descriptionIt: 'Materie, classi, programmazioni, esercizi e materiale didattico',
    keywords: [
      'didattica',
      'teaching',
      'scuola',
      'school',
      'materie',
      'classi',
      'lezioni',
      'programmazioni',
      'compiti',
      'esercizi',
      'insegnamento',
    ],
  },
  {
    id: 'certifications',
    icon: 'emoji_events',
    label: 'Certifications',
    labelIt: 'Certificazioni',
    color: 'var(--tab-certifications)',
    category: 'dev',
    categoryLabel: 'Dev & Studio',
    categoryLabelIt: 'Sviluppo & Studio',
    description: 'Certification trainer: practice & exam simulations',
    descriptionIt: 'Trainer per certificazioni: pratica ed esami simulati',
    keywords: [
      'certification',
      'certifications',
      'exam',
      'practice',
      'aws',
      'java',
      'quiz',
      'training',
      'certificazione',
      'esame',
    ],
  },
  {
    id: 'documents',
    icon: 'description',
    label: 'Documents',
    labelIt: 'Documenti',
    color: 'var(--tab-documents)',
    category: 'dev',
    categoryLabel: 'Dev & Studio',
    categoryLabelIt: 'Sviluppo & Studio',
    description: 'Edge OCR document conversion to Markdown (MiniCPM)',
    descriptionIt: 'Conversione documenti in Markdown con OCR Edge (MiniCPM)',
    keywords: [
      'documents',
      'documenti',
      'ocr',
      'minicpm',
      'pdf',
      'markdown',
      'office',
      'conversione',
    ],
  },

  // Vision & AI Labs
  {
    id: 'labs',
    icon: 'science',
    label: 'Labs',
    labelIt: 'Labs',
    color: 'var(--tab-vision)',
    category: 'vision',
    categoryLabel: 'Vision & Labs',
    categoryLabelIt: 'Visione & Labs',
    description: 'Vision, gestures, OCR, camera & AI experiments',
    descriptionIt: 'Visione, gesti, OCR, camera ed esperimenti AI',
    keywords: ['labs', 'vision', 'camera', 'gestures', 'ocr', 'experiments', 'webcam', 'ai'],
  },
];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    StatusBarComponent,
    AssistantTabComponent,
    KnowledgeTabComponent,
    CodeTabComponent,
    LabsTabComponent,
    LoaderOverlayComponent,
    InfoModalComponent,
    MeetingTabComponent,
    TranslateTabComponent,
    TodoTabComponent,
    TradingTabComponent,
    LearningTabComponent,
    DidatticaTabComponent,
    CertificationsTabComponent,
    DocumentStudioTabComponent,
    FormsModule,
    MatIconModule,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: {
    '(document:keydown)': 'handleKeyboard($event)',
  },
})
export class AppComponent implements OnInit {
  tabs = TABS;
  activeTab = signal<Tab>('assistant');
  overlayOpen = signal(true);
  infoOpen = signal(false);
  commandPaletteOpen = signal(false);
  commandQuery = signal('');
  selectedPaletteIndex = signal<number>(0);
  activeWorkspace = signal<WorkspaceFilter>('all');
  isOnline = signal(navigator.onLine);

  readonly toast = inject(ToastService);
  readonly llm = inject(LlmService);
  readonly assistant = inject(VoiceAssistantService);
  readonly settings = inject(SettingsService);
  readonly todoService = inject(TodoService);
  readonly secondBrain = inject(SecondBrainService);
  readonly i18n = inject(I18nService);
  readonly privacy = inject(PrivacyService);
  readonly speech = inject(SpeechService);

  settingsOpen = signal(false);
  readonly isLightTheme = this.settings.lightTheme;

  /** Tabs in the user-configured order (falls back to the default order). */
  readonly orderedTabs = computed(() => {
    const tabs = this.tabs.map((t) => this.localizeTab(t));
    const order = this.settings.tabOrder();
    if (!order.length) return tabs;
    const byId = new Map<string, TabDef>(tabs.map((t) => [t.id as string, t]));
    const ordered = order.map((id) => byId.get(id)).filter((t): t is TabDef => !!t);
    // Append tabs that are not in the saved order (e.g. newly added tabs).
    for (const t of tabs) {
      if (!order.includes(t.id)) ordered.push(t);
    }
    return ordered;
  });

  /** Only the tabs the user has not hidden (in the configured order). */
  readonly visibleTabs = computed(() =>
    this.orderedTabs().filter((t) => this.settings.isVisible(t.id)),
  );

  /** Visible tabs filtered by active workspace mode. */
  readonly displayTabs = computed(() => {
    const ws = this.activeWorkspace();
    const vis = this.visibleTabs();
    if (ws === 'all') return vis;
    return vis.filter((t) => t.category === ws);
  });

  /** Displayed tabs with computed headers/separators for the sidebar. */
  readonly displayItems = computed(() => {
    const items: { tab: TabDef; divider: boolean; category?: string }[] = [];
    const ws = this.activeWorkspace();
    let lastCategory: string | undefined;
    for (const t of this.displayTabs()) {
      const divider = ws === 'all' && t.categoryLabel !== lastCategory;
      if (divider) lastCategory = t.categoryLabel;
      items.push({ tab: t, divider, category: divider ? t.categoryLabel : undefined });
    }
    return items;
  });

  /** Omnipresent Command Palette items with fuzzy search, quick actions and system commands. */
  readonly paletteItems = computed<PaletteItem[]>(() => {
    const rawQ = this.commandQuery().trim();
    const lowerQ = rawQ.toLowerCase();
    const items: PaletteItem[] = [];

    // 1. Direct Quick Action: Todo
    if (/^(todo|task):\s*/i.test(rawQ)) {
      const text = rawQ.replace(/^(todo|task):\s*/i, '').trim();
      items.push({
        id: 'quick-todo',
        type: 'quick-action',
        title: text ? `Add to-do: "${text}"` : 'Create new To-Do task...',
        subtitle: text ? 'Press Enter to save to To-Do list' : 'Type task text after todo:',
        category: 'Quick Action',
        icon: 'add_task',
        color: 'var(--accent-purple)',
        shortcut: '↵ Enter',
        action: () => {
          if (text) {
            this.parseAndAddTodo(text);
            this.closeCommandPalette();
          }
        },
      });
      return items;
    }

    // 2. Direct Quick Action: Brain Note
    if (/^(note|brain|nota):\s*/i.test(rawQ)) {
      const text = rawQ.replace(/^(note|brain|nota):\s*/i, '').trim();
      items.push({
        id: 'quick-note',
        type: 'quick-action',
        title: text ? `Save to Second Brain: "${text}"` : 'Capture thought or note...',
        subtitle: text ? 'Press Enter to save to Second Brain notes' : 'Type note text after note:',
        category: 'Quick Action',
        icon: 'psychology',
        color: 'var(--tab-brain)',
        shortcut: '↵ Enter',
        action: () => {
          if (text) {
            this.parseAndAddBrainNote(text);
            this.closeCommandPalette();
          }
        },
      });
      return items;
    }

    // Quick Action Suggestions when searching action keywords
    if (
      !lowerQ ||
      'new add todo task reminder create'.includes(lowerQ) ||
      'nuovo todo task promemoria aggiungi'.includes(lowerQ)
    ) {
      items.push({
        id: 'action-suggest-todo',
        type: 'quick-action',
        title: 'New To-Do task',
        subtitle: 'Type todo: <text> to add a task quickly',
        category: 'Quick Actions',
        icon: 'add_task',
        color: 'var(--accent-purple)',
        shortcut: 'todo:',
        action: () => {
          this.commandQuery.set('todo: ');
        },
      });
    }

    if (
      !lowerQ ||
      'note capture thought brain memory idea'.includes(lowerQ) ||
      'nota appunto brain memoria secondo cervello'.includes(lowerQ)
    ) {
      items.push({
        id: 'action-suggest-note',
        type: 'quick-action',
        title: 'Capture thought in Brain',
        subtitle: 'Type note: <text> to store in Second Brain',
        category: 'Quick Actions',
        icon: 'psychology',
        color: 'var(--tab-brain)',
        shortcut: 'note:',
        action: () => {
          this.commandQuery.set('note: ');
        },
      });
    }

    // System actions
    const systemActions: PaletteItem[] = [
      {
        id: 'sys-theme',
        type: 'system',
        title: this.isLightTheme() ? 'Switch to Dark Theme' : 'Switch to Light Theme',
        subtitle: 'Toggle interface color palette',
        category: 'System',
        icon: this.isLightTheme() ? 'dark_mode' : 'light_mode',
        color: 'var(--accent-amber)',
        action: () => {
          this.toggleTheme();
          this.closeCommandPalette();
        },
      },
      {
        id: 'sys-model',
        type: 'system',
        title: 'On-Device AI Model Manager',
        subtitle: `Status: ${this.llm.modelStatus()} (${this.llm.modelName()})`,
        category: 'System',
        icon: 'bolt',
        color: 'var(--accent-blue)',
        action: () => {
          this.overlayOpen.set(true);
          this.closeCommandPalette();
        },
      },
      {
        id: 'sys-settings',
        type: 'system',
        title: 'Settings & Personalization',
        subtitle: 'Reorder or hide tabs, language and wake word',
        category: 'System',
        icon: 'settings',
        color: 'var(--text-1)',
        action: () => {
          this.settingsOpen.set(true);
          this.closeCommandPalette();
        },
      },
      {
        id: 'sys-info',
        type: 'system',
        title: 'About INES',
        subtitle: 'Edge AI architecture, privacy and technical details',
        category: 'System',
        icon: 'info',
        color: 'var(--accent-rose)',
        action: () => {
          this.infoOpen.set(true);
          this.closeCommandPalette();
        },
      },
    ];

    for (const sys of systemActions) {
      if (
        !lowerQ ||
        sys.title.toLowerCase().includes(lowerQ) ||
        sys.subtitle?.toLowerCase().includes(lowerQ)
      ) {
        items.push(sys);
      }
    }

    // Matching Tabs
    const visible = this.visibleTabs();
    const matchingTabs = visible.filter((t) => {
      if (!lowerQ) return true;
      return (
        t.label.toLowerCase().includes(lowerQ) ||
        t.id.toLowerCase().includes(lowerQ) ||
        t.categoryLabel.toLowerCase().includes(lowerQ) ||
        t.description.toLowerCase().includes(lowerQ) ||
        t.keywords.some((k) => k.toLowerCase().includes(lowerQ))
      );
    });

    for (const t of matchingTabs) {
      items.push({
        id: `tab-${t.id}`,
        type: 'tab',
        title: t.label,
        subtitle: t.description,
        category: t.categoryLabel,
        icon: t.icon,
        color: t.color,
        action: () => {
          this.selectCommandTab(t.id);
        },
      });
    }

    return items;
  });

  filteredTabs = computed(() => {
    const q = this.commandQuery().toLowerCase();
    const vis = this.visibleTabs();
    if (!q) return vis;
    return vis.filter((t) => t.label.toLowerCase().includes(q));
  });

  toggleTab(id: Tab) {
    if (this.settings.isVisible(id) && this.visibleTabs().length <= 1) {
      this.toast.show('At least one tab must remain visible');
      return;
    }
    this.settings.toggle(id);
  }

  moveTab(id: Tab, dir: -1 | 1) {
    // Operate on the full displayed order (includes tabs missing from the saved order).
    const order = this.orderedTabs().map((t) => t.id);
    const idx = order.indexOf(id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const next = [...order];
    [next[idx], next[target]] = [next[target], next[idx]];
    this.settings.setOrder(next);
  }

  resetTabs() {
    this.settings.reset();
    this.toast.success('Settings reset');
  }

  /** Returns the tab definition with label/description/category in the UI language. */
  private localizeTab(t: TabDef): TabDef {
    if (!this.i18n.isIt()) return t;
    return {
      ...t,
      label: t.labelIt,
      description: t.descriptionIt,
      categoryLabel: t.categoryLabelIt,
    };
  }

  ngOnInit() {
    window.addEventListener('online', () => this.isOnline.set(true));
    window.addEventListener('offline', () => this.isOnline.set(false));

    try {
      const savedTab = sessionStorage.getItem('ines_active_tab');
      if (savedTab && this.tabs.some((t) => t.id === savedTab)) {
        this.activeTab.set(savedTab as Tab);
      }
      const savedWs = sessionStorage.getItem('ines_active_workspace') as WorkspaceFilter | null;
      if (savedWs && ['all', 'productivity', 'dev', 'vision'].includes(savedWs)) {
        this.activeWorkspace.set(savedWs);
      }
    } catch {
      /* best effort */
    }
    if (this.settings.wakeOnStartup()) {
      try {
        this.assistant.startWake();
      } catch {
        /* mic may require a user gesture */
      }
    }
    // 1. Try to load from IndexedDB cache first
    this.llm
      .initModelFromCache()
      .then((loadedFromCache) => {
        if (loadedFromCache) {
          this.overlayOpen.set(false);
        } else {
          // No cached model. Check if a model was loaded previously in this tab session (e.g. tab refresh in incognito)
          this.checkSessionFallback();
        }
      })
      .catch((err) => {
        console.error('Cache load error:', err);
        this.checkSessionFallback();
      });
  }

  private async checkSessionFallback() {
    try {
      if (sessionStorage.getItem('model_loaded_previously') === 'true') {
        const url = '/models/gemma-4-E2B-it-gpu.litertlm';
        try {
          const res = await fetch(url, { method: 'HEAD' });
          const cl = parseInt(res.headers.get('content-length') || '0', 10);
          // Some dev/static servers omit Content-Length on HEAD; treat a 200 as
          // available in that case instead of silently skipping the load.
          if (res.ok && (cl === 0 || cl > 100 * 1024 * 1024)) {
            await this.llm.initModelFromUrl(url, 'gemma-4-E2B-it-gpu.litertlm');
            this.overlayOpen.set(false);
            return;
          }
        } catch {
          /* URL unreachable — fall through */
        }
      }
    } catch {
      /* sessionStorage unavailable */
    }
    this.llm.modelStatus.set('idle');
    this.llm.modelName.set('No model loaded');
  }

  openCommandPalette() {
    this.commandPaletteOpen.set(true);
    this.commandQuery.set('');
    this.selectedPaletteIndex.set(0);
  }

  closeCommandPalette() {
    this.commandPaletteOpen.set(false);
    this.commandQuery.set('');
    this.selectedPaletteIndex.set(0);
  }

  setWorkspace(ws: WorkspaceFilter) {
    this.activeWorkspace.set(ws);
    try {
      sessionStorage.setItem('ines_active_workspace', ws);
    } catch {
      /* best effort */
    }
  }

  parseAndAddTodo(raw: string): void {
    const clean = raw.trim();
    if (!clean) return;
    const isPriority = /!|urgente|urgent/i.test(clean);
    const text = clean.replace(/!|urgente|urgent/gi, '').trim();
    this.todoService.add(text || clean, isPriority ? 'priority' : 'normal');
    this.toast.success(`To-Do added: "${text || clean}"${isPriority ? ' (Priority)' : ''}`);
  }

  parseAndAddBrainNote(raw: string): void {
    const clean = raw.trim();
    if (!clean) return;
    this.secondBrain.capture(clean, 'typed');
    this.toast.success('Note saved to Second Brain');
  }

  handleKeyboard(e: KeyboardEvent) {
    // Open/Toggle Command Palette: Cmd+K or Ctrl+K
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (this.commandPaletteOpen()) {
        this.closeCommandPalette();
      } else {
        this.openCommandPalette();
      }
      return;
    }

    // Keyboard navigation inside Command Palette
    if (this.commandPaletteOpen()) {
      const items = this.paletteItems();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length > 0) {
          this.selectedPaletteIndex.update((i) => (i + 1) % items.length);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length > 0) {
          this.selectedPaletteIndex.update((i) => (i - 1 + items.length) % items.length);
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const current = items[this.selectedPaletteIndex()];
        if (current) {
          void current.action();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeCommandPalette();
        return;
      }
    }

    if (e.key === 'Escape') {
      if (this.infoOpen()) this.infoOpen.set(false);
      if (this.overlayOpen()) this.overlayOpen.set(false);
      if (this.settingsOpen()) this.settingsOpen.set(false);
      if (this.commandPaletteOpen()) this.closeCommandPalette();
    }
  }

  selectCommandTab(tab: Tab) {
    this.activeTab.set(tab);
    this.closeCommandPalette();
    try {
      sessionStorage.setItem('ines_active_tab', tab);
    } catch {
      /* best effort */
    }

    // Auto-switch workspace filter if the selected tab belongs to another workspace
    const def = this.tabs.find((t) => t.id === tab);
    if (def && this.activeWorkspace() !== 'all' && def.category !== this.activeWorkspace()) {
      this.setWorkspace(def.category);
    }
  }

  toggleTheme() {
    this.isLightTheme.update((v) => !v);
  }

  /** Human-readable label for the current STT model state (Settings panel). */
  sttStatusLabel(): string {
    if (this.settings.sttEngine() !== 'vosk') return '';
    switch (this.speech.sttStatus()) {
      case 'loading':
        return this.i18n.t('settings.sttStatus.loading');
      case 'ready':
        return this.i18n.t('settings.sttStatus.ready');
      case 'error':
        return this.speech.sttError() || this.i18n.t('settings.sttStatus.error');
      default:
        return '';
    }
  }

  togglePrivacy() {
    this.privacy.toggle();
    this.toast.show(
      this.privacy.enabled()
        ? 'Modalità privacy attiva: dati locali non letti/scritti e live trading sospeso'
        : 'Modalità privacy disattivata: salvataggio locale di nuovo attivo',
    );
  }

  private themeEffect = effect(() => {
    document.body.classList.toggle('theme-light', this.isLightTheme());
  });

  private navEffect = effect(() => {
    const tab = this.assistant.requestedTab();
    if (tab && this.tabs.some((t) => t.id === tab)) {
      this.selectCommandTab(tab as Tab);
      this.assistant.requestedTab.set(null);
    }
  });

  private digestEffect = effect(() => {
    if (this.llm.isReady()) {
      void this.assistant.maybeRunDailyDigest();
    }
  });

  /** If the active tab gets hidden, fall back to the first visible one. */
  private visibilityEffect = effect(() => {
    const vis = this.visibleTabs();
    if (vis.length === 0) return;
    if (!vis.some((t) => t.id === this.activeTab())) {
      this.selectCommandTab(vis[0].id);
    }
  });
}
