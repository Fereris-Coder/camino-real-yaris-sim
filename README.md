# Camino Real — Simulador 3D de Manejo y Topografía Real (Salcedo – Panzaleo – Yambo)

Simulador de manejo en 3D con físicas a **120 Hz** de un **Toyota Yaris 2009 1.5L VVT-i (XP90 / 1NZ-FE)** sobre la topografía real (DEM 30m + OpenStreetMap + OpenTopoMap 3D + Satélite) del corredor **Salcedo – Panzaleo – Camino Real – Laguna de Yambo (Cotopaxi, Ecuador, 2,497–2,776 msnm)**.

## Características Principales

- **Motor de Físicas 120 Hz** (`simulador/src/physics/vehiclePhysics.ts`):
  - Curva de torque real del motor **1NZ-FE** con corrección barométrica por altitud andina (`~2,650 msnm`).
  - Modelo de llantas **Pacejka** con elipse de fricción, temperatura real de neumáticos (°C), fatiga térmica de frenos (*brake fade*), suspensión asimétrica bump/rebound, barras estabilizadoras (ARB), transferencia dinámica de peso, ABS, TCS y diferencial LSD mecánico.
  - Soporte nativo para teclado y **mando/volante (`Gamepad API`)**.
- **Topografía Real 3D + Estudio de Ruta Aislada** (`O` — `TOPO 3D`):
  - Malla DEM 30m de alta resolución (`172 × 156`, 278.5 m de relieve real) con texturas proyectadas 1:1 de **OpenTopoMap 3D** (curvas de nivel OSM), **Satélite Real** y **Relieve Hipsométrico**.
  - Cámara orbital 3D, exageración de relieve vertical (`1.0×`–`2.5×`), aislamiento del corredor de ruta con cinta coloreada por pendiente y perfil altitudinal 2D interactivo.
- **Taller / Tune estilo Forza (`G`)**:
  - 12 categorías de mejoras (Admisión, Escape, ECU/Levas, Turbo Kit, Frenos, Suspensión, Estabilizadoras, Peso, Compuesto/Ancho de Llantas, Caja 5MT/6MT, Diferencial LSD), ajuste fino por sliders, clase PI (`D` → `S1`) y dinamómetro comparativo (Nivel del Mar vs. 2,640 msnm).
- **Flujo Blender 4.5 → GLB**:
  - Modelo 3D del Toyota Yaris 2009 esculpido en `blender/yaris_2009.blend` y exportado a `simulador/public/models/yaris_2009.glb` con ruedas independientes y cabina interior con tablero digital 3D funcional.

## Cómo ejecutar localmente

```bash
cd simulador
npm install
npm run dev
```

Abre `http://localhost:5173` en tu navegador.

## Controles

| Tecla | Acción |
|---|---|
| `W / S` o `↑ / ↓` | Acelerar / Frenar |
| `A / D` o `← / →` | Dirección |
| `Space` | Freno de mano |
| `E / Q` (`Shift / Ctrl`) | Subir / Bajar marcha |
| `X` | Alternar transmisión Automática / Manual |
| `C` | Cambiar cámara (Persecución / Cabina Piloto / Capó / Lejana) |
| `O` | Abrir **Estudio Topo 3D** (montaña + ruta aislada) |
| `L` | Cambiar capa 3D (Satélite / OpenTopoMap 3D / Relieve) |
| `G` | Abrir **Taller / Tune y Dinamómetro** |
| `M` | Mapa topográfico, teletransporte y carreras cronometradas |
| `T` | Mostrar / Ocultar telemetría en vivo |
| `V` | Activar / Desactivar audio procedural |
| `R` | Reubicar en la vía más cercana |
