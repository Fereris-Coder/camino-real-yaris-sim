import { ComputedVehicleSpecs, TuneState, UpgradeCategory, UpgradeState } from '../types';
import { UPGRADE_CATALOG } from '../physics/yarisSpecs';

export class GarageUi {
  private readonly modal = document.getElementById('garage-modal')!;
  private readonly catWrap = document.getElementById('upgrade-categories')!;
  private readonly optWrap = document.getElementById('upgrade-options')!;
  private readonly tuneWrap = document.getElementById('tune-sliders')!;
  private readonly specWrap = document.getElementById('spec-cards')!;
  private readonly perfWrap = document.getElementById('perf-bars')!;
  private readonly piBadge = document.getElementById('garage-pi')!;
  private readonly dynoCanvas = document.getElementById('dyno-canvas') as HTMLCanvasElement;
  private readonly dynoNotes = document.getElementById('dyno-notes')!;

  private activeCategory: UpgradeCategory = 'aspiration';
  private upgrades: UpgradeState;
  private tune: TuneState;
  private onChange: (up: UpgradeState, tune: TuneState) => ComputedVehicleSpecs;

  constructor(
    upgrades: UpgradeState,
    tune: TuneState,
    onChange: (up: UpgradeState, tune: TuneState) => ComputedVehicleSpecs,
    onResetStock: () => { up: UpgradeState; tune: TuneState; specs: ComputedVehicleSpecs },
    onClose: () => void
  ) {
    this.upgrades = upgrades;
    this.tune = tune;
    this.onChange = onChange;

    // Tabs
    document.querySelectorAll('.g-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = (btn as HTMLElement).dataset.tab!;
        document.querySelectorAll('.g-tab').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`tab-${tab}`)!.classList.add('active');
        if (tab === 'dyno') {
          this.drawDyno(this.onChange(this.upgrades, this.tune));
        }
      });
    });

    document.getElementById('btn-close-garage')!.addEventListener('click', (e) => {
      e.stopPropagation();
      onClose();
    });
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) onClose();
    });
    document.getElementById('btn-reset-stock')!.addEventListener('click', () => {
      const res = onResetStock();
      this.upgrades = res.up;
      this.tune = res.tune;
      this.renderAll(res.specs);
    });
  }

  public open(specs: ComputedVehicleSpecs): void {
    this.modal.classList.remove('hidden');
    this.renderAll(specs);
  }

  public close(): void {
    this.modal.classList.add('hidden');
  }

  public isOpen(): boolean {
    return !this.modal.classList.contains('hidden');
  }

  private renderAll(specs: ComputedVehicleSpecs): void {
    this.renderCategories();
    this.renderOptions();
    this.renderTuning();
    this.renderSpecs(specs);
    this.drawDyno(specs);
  }

  private renderCategories(): void {
    this.catWrap.innerHTML = '';
    for (const cat of UPGRADE_CATALOG) {
      const btn = document.createElement('button');
      btn.className = `cat-btn ${cat.id === this.activeCategory ? 'active' : ''}`;
      const lvl = this.upgrades[cat.id];
      btn.textContent = lvl > 0 ? `${cat.label} ★${lvl}` : cat.label;
      btn.addEventListener('click', () => {
        this.activeCategory = cat.id;
        this.renderCategories();
        this.renderOptions();
      });
      this.catWrap.appendChild(btn);
    }
  }

  private renderOptions(): void {
    const cat = UPGRADE_CATALOG.find((c) => c.id === this.activeCategory)!;
    const equippedLvl = this.upgrades[cat.id];
    this.optWrap.innerHTML = '';

    for (const opt of cat.options) {
      const card = document.createElement('div');
      card.className = `part-card ${opt.level === equippedLvl ? 'equipped' : ''}`;
      card.innerHTML = `
        <div>
          <div class="part-title">${opt.name}</div>
          <div class="part-desc">${opt.desc}</div>
        </div>
        <div class="part-badge">${opt.level === equippedLvl ? 'EQUIPADO' : opt.deltaLabel}</div>
      `;
      card.addEventListener('click', () => {
        this.upgrades[cat.id] = opt.level;
        const specs = this.onChange(this.upgrades, this.tune);
        this.renderCategories();
        this.renderOptions();
        this.renderSpecs(specs);
        this.drawDyno(specs);
      });
      this.optWrap.appendChild(card);
    }
  }

  private renderTuning(): void {
    const sliders: {
      key: keyof TuneState;
      label: string;
      min: number;
      max: number;
      step: number;
      fmt: (v: number) => string;
      help: string;
    }[] = [
      {
        key: 'finalDrive',
        label: 'Relación Final (Final Drive)',
        min: 3.1,
        max: 4.8,
        step: 0.05,
        fmt: (v) => v.toFixed(2),
        help: 'Mayor = más aceleración en subidas; Menor = mayor velocidad punta en la E35.',
      },
      {
        key: 'brakeBias',
        label: 'Balance de Frenos (Delantero)',
        min: 0.52,
        max: 0.78,
        step: 0.02,
        fmt: (v) => `${Math.round(v * 100)}% Del`,
        help: 'Más atrás ayuda a rotar el Yaris al entrar en curvas cerradas.',
      },
      {
        key: 'frontSpring',
        label: 'Rigidez Espirales Delanteros',
        min: 0.7,
        max: 1.6,
        step: 0.05,
        fmt: (v) => `${Math.round(v * 100)}%`,
        help: 'Controla cabeceo al frenar y respuesta inicial de dirección.',
      },
      {
        key: 'rearSpring',
        label: 'Rigidez Espirales Traseros',
        min: 0.7,
        max: 1.6,
        step: 0.05,
        fmt: (v) => `${Math.round(v * 100)}%`,
        help: 'Más rígido atrás reduce subviraje típico de tracción delantera.',
      },
      {
        key: 'frontArb',
        label: 'Estabilizadora Delantera (ARB)',
        min: 0.6,
        max: 1.8,
        step: 0.05,
        fmt: (v) => `${Math.round(v * 100)}%`,
        help: 'Demasiado rígida adelante aumenta el subviraje en curvas lentas.',
      },
      {
        key: 'rearArb',
        label: 'Estabilizadora Trasera (ARB)',
        min: 0.6,
        max: 1.8,
        step: 0.05,
        fmt: (v) => `${Math.round(v * 100)}%`,
        help: 'Aumentarla hace al Yaris FWD más ágil en curvas de Panzaleo.',
      },
      {
        key: 'rideHeight',
        label: 'Altura de Suspensión',
        min: -0.045,
        max: 0.02,
        step: 0.005,
        fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 1000)} mm`,
        help: 'Más bajo = centro de gravedad más bajo y menos balanceo.',
      },
      {
        key: 'diffLock',
        label: 'Bloqueo Diferencial (LSD)',
        min: 0.0,
        max: 1.0,
        step: 0.05,
        fmt: (v) => `${Math.round(v * 100)}%`,
        help: 'Efectivo cuando instalas Diferencial LSD. Evita patinaje interior.',
      },
    ];

    this.tuneWrap.innerHTML = '';
    for (const s of sliders) {
      const val = this.tune[s.key] as number;
      const item = document.createElement('div');
      item.className = 'tune-item';
      item.innerHTML = `
        <div class="tune-head">
          <span>${s.label}</span>
          <strong class="t-val">${s.fmt(val)}</strong>
        </div>
        <input type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${val}" />
        <div class="tune-help">${s.help}</div>
      `;
      const input = item.querySelector('input')!;
      const labelVal = item.querySelector('.t-val')!;
      input.addEventListener('input', () => {
        const nv = parseFloat(input.value);
        (this.tune[s.key] as number) = nv;
        labelVal.textContent = s.fmt(nv);
        const specs = this.onChange(this.upgrades, this.tune);
        this.renderSpecs(specs);
      });
      this.tuneWrap.appendChild(item);
    }

    // ABS & TCS toggles
    const assistItem = document.createElement('div');
    assistItem.className = 'tune-item';
    assistItem.style.gridColumn = 'span 2';
    assistItem.innerHTML = `
      <div class="tune-head">
        <span>Asistencias Electrónicas de Conducción</span>
        <div style="display:flex;gap:14px;">
          <label style="cursor:pointer;"><input type="checkbox" id="chk-abs" ${this.tune.absEnabled ? 'checked' : ''}/> ABS</label>
          <label style="cursor:pointer;"><input type="checkbox" id="chk-tcs" ${this.tune.tcsEnabled ? 'checked' : ''}/> Control Tracción (TCS)</label>
        </div>
      </div>
      <div class="tune-help">Desactiva ABS o TCS para experimentar bloqueo real de ruedas y torque-steer puro del Yaris.</div>
    `;
    assistItem.querySelector('#chk-abs')!.addEventListener('change', (e) => {
      this.tune.absEnabled = (e.target as HTMLInputElement).checked;
      this.onChange(this.upgrades, this.tune);
    });
    assistItem.querySelector('#chk-tcs')!.addEventListener('change', (e) => {
      this.tune.tcsEnabled = (e.target as HTMLInputElement).checked;
      this.onChange(this.upgrades, this.tune);
    });
    this.tuneWrap.appendChild(assistItem);
  }

  private renderSpecs(specs: ComputedVehicleSpecs): void {
    this.piBadge.textContent = `${specs.piClass} ${specs.piScore}`;
    this.specWrap.innerHTML = `
      <div class="spec-card"><div class="spec-lbl">Potencia (2,640 msnm)</div><div class="spec-val">${specs.peakHpAltitude} hp</div></div>
      <div class="spec-card"><div class="spec-lbl">Potencia (Nivel Mar)</div><div class="spec-val">${specs.peakHpSeaLevel} hp</div></div>
      <div class="spec-card"><div class="spec-lbl">Torque Máximo (Altura)</div><div class="spec-val">${specs.peakTorqueNm} Nm</div></div>
      <div class="spec-card"><div class="spec-lbl">Peso Total</div><div class="spec-val">${specs.massKg} kg</div></div>
      <div class="spec-card"><div class="spec-lbl">Relación Peso/Potencia</div><div class="spec-val">${(specs.massKg / Math.max(1, specs.peakHpAltitude)).toFixed(1)} kg/hp</div></div>
      <div class="spec-card"><div class="spec-lbl">Agarre Llantas (μ)</div><div class="spec-val">${specs.tireGripMu.toFixed(2)} (${specs.tireWidthMm}mm)</div></div>
      <div class="spec-card"><div class="spec-lbl">Corte RPM / Marchas</div><div class="spec-val">${specs.redlineRpm} / ${specs.gearRatios.length}MT</div></div>
      <div class="spec-card"><div class="spec-lbl">Boost Turbo Máx</div><div class="spec-val">${specs.maxBoostBar.toFixed(2)} bar</div></div>
    `;

    const bars: [string, number][] = [
      ['Velocidad', specs.ratings.speed],
      ['Manejo', specs.ratings.handling],
      ['Aceleración', specs.ratings.acceleration],
      ['Frenado', specs.ratings.braking],
      ['Salida', specs.ratings.launch],
    ];
    this.perfWrap.innerHTML = bars
      .map(
        ([lbl, v]) => `
      <div class="perf-row">
        <span>${lbl}</span>
        <div class="perf-track"><div class="perf-fill" style="width:${Math.min(100, v * 10)}%"></div></div>
        <strong>${v.toFixed(1)}</strong>
      </div>
    `
      )
      .join('');
  }

  private drawDyno(specs: ComputedVehicleSpecs): void {
    const ctx = this.dynoCanvas.getContext('2d')!;
    const w = this.dynoCanvas.width;
    const h = this.dynoCanvas.height;
    const pad = { l: 44, r: 18, t: 18, b: 30 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    ctx.clearRect(0, 0, w, h);

    const maxRpm = specs.redlineRpm;
    const maxY = Math.max(220, specs.peakTorqueNm * 1.25, specs.peakHpSeaLevel * 1.25);

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ph * i) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillStyle = '#9aa7b8';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(String(Math.round(maxY * (1 - i / 4))), 6, y + 3);
    }

    const plotCurve = (fn: (rpm: number) => number, color: string, dashed = false) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.beginPath();
      for (let rpm = 1000; rpm <= maxRpm; rpm += 150) {
        const x = pad.l + ((rpm - 1000) / (maxRpm - 1000)) * pw;
        const y = pad.t + ph * (1 - Math.min(1, fn(rpm) / maxY));
        if (rpm === 1000) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    // Sea level HP (dashed dim)
    plotCurve((r) => (specs.torqueAtRpm(r, 0, specs.maxBoostBar) * r) / 7127, 'rgba(255,255,255,0.32)', true);
    // Salcedo 2640m HP (solid cyan/green)
    plotCurve((r) => (specs.torqueAtRpm(r, 2640, specs.maxBoostBar) * r) / 7127, '#00e5a0');
    // Salcedo 2640m Torque (solid hot pink)
    plotCurve((r) => specs.torqueAtRpm(r, 2640, specs.maxBoostBar), '#ff2e63');

    // Legend
    ctx.font = '11px Inter, sans-serif';
    ctx.fillStyle = '#00e5a0';
    ctx.fillText('— HP en Salcedo (2,640m)', pad.l + 10, pad.t + 14);
    ctx.fillStyle = '#ff2e63';
    ctx.fillText('— Torque Nm (2,640m)', pad.l + 175, pad.t + 14);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('--- HP Nivel del Mar', pad.l + 325, pad.t + 14);

    // RPM labels
    ctx.fillStyle = '#9aa7b8';
    ctx.font = '10px JetBrains Mono, monospace';
    for (let rpm = 1000; rpm <= maxRpm; rpm += 1000) {
      const x = pad.l + ((rpm - 1000) / (maxRpm - 1000)) * pw;
      ctx.fillText(`${rpm / 1000}k`, x - 6, h - 10);
    }

    this.dynoNotes.innerHTML = `
      <strong>Motor:</strong> Toyota 1NZ-FE 1.5L DOHC VVT-i (${specs.maxBoostBar > 0 ? `Turbo ${specs.maxBoostBar.toFixed(2)} bar` : 'Atmosférico'}) ·
      <strong>Tracción:</strong> Delantera (FWD) ·
      <strong>Relaciones:</strong> ${specs.gearRatios.map((g) => g.toFixed(2)).join(' / ')} × ${specs.finalDrive.toFixed(2)} final.
    `;
  }
}
