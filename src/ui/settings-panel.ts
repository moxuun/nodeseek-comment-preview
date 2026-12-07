import { createElement } from '../core/dom.js';

export interface Settings {
  mode: 'thread' | 'original';
  maxPages: number;
  density: 'comfortable' | 'compact';
  theme: 'auto' | 'dark';
}

interface SettingsPanelProps {
  initialValues: Settings;
  onChange: (patch: Partial<Settings>) => Settings;
  onReset: () => Settings;
  onClose: () => void;
}

function createSelect(options: ReadonlyArray<readonly [string, string]>, initialValue: string, onChange: (value: string) => void): HTMLSelectElement {
  const select = document.createElement('select');
  for (let i = 0; i < options.length; i += 1) {
    const [value, label] = options[i];
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }
  select.value = initialValue;
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

function createField(label: string, control: HTMLElement, note?: string): HTMLLabelElement {
  const field = createElement('label', 'xns-settings-field') as HTMLLabelElement;
  field.appendChild(createElement('span', 'xns-settings-label', label));
  field.appendChild(control);
  if (note) field.appendChild(createElement('small', 'xns-settings-note', note));
  return field;
}

// 零依赖原生设置面板：避免在 document-start 同步加载和初始化约 640 KB 的 React 运行时。
export function mountSettingsPanel(host: HTMLElement, { initialValues, onChange, onReset, onClose }: SettingsPanelProps): () => void {
  const section = createElement('section', 'xns-settings-panel');
  section.setAttribute('role', 'dialog');
  section.setAttribute('aria-modal', 'true');
  section.setAttribute('aria-labelledby', 'xns-settings-title');

  const header = createElement('header', 'xns-settings-header');
  const title = createElement('h2', '', '预览设置');
  title.id = 'xns-settings-title';
  const closeButton = createElement('button', 'xns-settings-close', '×') as HTMLButtonElement;
  closeButton.type = 'button';
  closeButton.title = '关闭设置';
  closeButton.setAttribute('aria-label', '关闭设置');
  closeButton.addEventListener('click', onClose);
  header.append(title, closeButton);

  let modeSelect!: HTMLSelectElement;
  let maxPagesSelect!: HTMLSelectElement;
  let densitySelect!: HTMLSelectElement;
  let themeSelect!: HTMLSelectElement;

  const syncValues = (values: Settings): void => {
    modeSelect.value = values.mode;
    maxPagesSelect.value = String(values.maxPages);
    densitySelect.value = values.density;
    themeSelect.value = values.theme;
  };
  const apply = (patch: Partial<Settings>): void => syncValues(onChange(patch));

  modeSelect = createSelect(
    [['thread', '楼中楼'], ['original', '原版评论']],
    initialValues.mode,
    (value) => apply({ mode: value === 'original' ? 'original' : 'thread' }),
  );
  maxPagesSelect = createSelect(
    [10, 20, 25, 30, 50].map((pages) => [String(pages), `${pages} 页`] as const),
    String(initialValues.maxPages),
    (value) => apply({ maxPages: Number(value) }),
  );
  densitySelect = createSelect(
    [['comfortable', '舒适'], ['compact', '紧凑']],
    initialValues.density,
    (value) => apply({ density: value === 'compact' ? 'compact' : 'comfortable' }),
  );
  themeSelect = createSelect(
    [['auto', '跟随 NodeSeek'], ['dark', '深色']],
    initialValues.theme,
    (value) => apply({ theme: value === 'dark' ? 'dark' : 'auto' }),
  );

  const form = createElement('div', 'xns-settings-form');
  form.append(
    createField('默认评论布局', modeSelect, '只影响帖子详情页，切换会立即生效。'),
    createField('自动读取页数', maxPagesSelect, '最多 50 页；修改后在下次刷新或打开帖子时生效。'),
    createField('评论密度', densitySelect),
    createField('主题', themeSelect),
  );

  const actions = createElement('footer', 'xns-settings-actions');
  const resetButton = createElement('button', '', '恢复默认') as HTMLButtonElement;
  resetButton.type = 'button';
  resetButton.addEventListener('click', () => syncValues(onReset()));
  const doneButton = createElement('button', 'xns-settings-primary', '完成') as HTMLButtonElement;
  doneButton.type = 'button';
  doneButton.addEventListener('click', onClose);
  actions.append(resetButton, doneButton);

  section.append(header, form, actions);
  host.appendChild(section);
  closeButton.focus();

  return () => { section.remove(); };
}
