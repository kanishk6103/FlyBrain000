export interface Settings { speedBL: number; distBL: number; sizeBL: number; sensitivity: number; barrage: boolean; slowmo: boolean; vectors: boolean; brainOn: boolean }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class Controls {
  /** Reflect the active camera mode on the segmented control. */
  setCamera(mode: string, hint?: string) {
    document.querySelectorAll<HTMLButtonElement>('#cam button[data-cam]').forEach(b => b.classList.toggle('on', b.dataset.cam === mode));
    const h = document.getElementById('cam-hint'); if (h && hint !== undefined) h.textContent = hint;
  }

  settings: Settings = { speedBL: 12, distBL: 40, sizeBL: 2, sensitivity: 1, barrage: false, slowmo: false, vectors: false, brainOn: true };
  onChange: (() => void) | null = null;
  onThrow: (() => void) | null = null;
  onReset: (() => void) | null = null;
  onCamera: ((mode: 'orbit' | 'fly' | 'asteroid') => void) | null = null;

  constructor() {
    const slider = (id: string, out: string, key: 'speedBL' | 'distBL' | 'sizeBL' | 'sensitivity', fmt: (v: number) => string) => {
      const el = $<HTMLInputElement>(id), o = $<HTMLOutputElement>(out);
      const apply = () => { const v = parseFloat(el.value); this.settings[key] = v; o.value = fmt(v); el.style.setProperty('--p', `${((v - +el.min) / (+el.max - +el.min)) * 100}%`); this.onChange?.(); };
      el.addEventListener('input', apply); apply();
    };
    slider('in-speed', 'out-speed', 'speedBL', v => v.toFixed(0));
    slider('in-dist', 'out-dist', 'distBL', v => v.toFixed(0));
    slider('in-size', 'out-size', 'sizeBL', v => v.toFixed(1));
    slider('in-sens', 'out-sens', 'sensitivity', v => v.toFixed(1));
    const toggle = (id: string, key: 'barrage' | 'slowmo' | 'vectors' | 'brainOn') => {
      const b = $<HTMLButtonElement>(id);
      const set = (v: boolean) => { this.settings[key] = v; b.classList.toggle('on', v); this.onChange?.(); };
      b.addEventListener('click', () => set(!this.settings[key]));
      return set;
    };
    const tb = toggle('btn-barrage', 'barrage'), ts = toggle('btn-slowmo', 'slowmo'), tv = toggle('btn-vectors', 'vectors'), tbr = toggle('btn-brain', 'brainOn');
    $('btn-throw').addEventListener('click', () => this.onThrow?.());
    document.querySelectorAll<HTMLButtonElement>('#cam button[data-cam]').forEach(b => b.addEventListener('click', () => this.onCamera?.(b.dataset.cam as 'orbit' | 'fly' | 'asteroid')));
    $('btn-reset').addEventListener('click', () => this.onReset?.());
    window.addEventListener('keydown', e => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.code === 'Space') { e.preventDefault(); this.onThrow?.(); }
      else if (e.key === 'b') tb(!this.settings.barrage); else if (e.key === 's') ts(!this.settings.slowmo);
      else if (e.key === 'v') tv(!this.settings.vectors); else if (e.key === 'n') tbr(!this.settings.brainOn);
      else if (e.key === 'r') this.onReset?.();
      else if (e.key === '1') this.onCamera?.('orbit'); else if (e.key === '2') this.onCamera?.('fly'); else if (e.key === '3') this.onCamera?.('asteroid');
      else if (e.key === 'Escape') this.onCamera?.('orbit');
    });
  }
}
