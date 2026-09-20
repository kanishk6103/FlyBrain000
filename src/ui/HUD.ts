const $ = (id: string) => document.getElementById(id)!;

export class HUD {
  private rt = $('hud-rt'); private dodges = $('hud-dodges'); private hits = $('hud-hits'); private inflight = $('hud-inflight');
  private gf = $('hud-gf').querySelector('i') as HTMLElement; private flashEl = $('flash'); private timer = 0;

  set(rtMs: number | null, dodges: number, hits: number, inflight: number, gf: number) {
    this.rt.textContent = rtMs == null ? '—' : rtMs.toFixed(0);
    this.dodges.textContent = String(dodges); this.hits.textContent = String(hits); this.inflight.textContent = String(inflight);
    this.gf.style.setProperty('--gf', `${Math.round(Math.min(1, gf) * 100)}%`);
  }

  flash(kind: 'escape' | 'hit', text: string) {
    const el = this.flashEl; el.textContent = text; el.className = `show ${kind}`;
    clearTimeout(this.timer); this.timer = window.setTimeout(() => { el.className = kind; }, 450);
  }
}
