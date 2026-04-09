# CLAUDE.md

## Project Overview

Single-file HTML application: **API 5CT Von Mises Triaxial Pipe Calculator**

Performs combined loading analysis (hoop, axial, radial stresses + Von Mises equivalent) for oilfield tubulars per API 5CT / ISO 11960, using thick-wall Lame equations evaluated at the inner bore.

## Repository Structure

```
index.html   — entire app (HTML + CSS + JS in one file)
LICENSE
```

No build system, no dependencies, no package manager. Open `index.html` directly in a browser.

## Engineering Context

**Stress model (inner wall):**
- Hoop stress: Lame thick-wall equation — `σ_θ = (pi(ri² + ro²) - 2·pe·ro²) / (ro² - ri²)`
- Radial stress: `σ_r = -pi` (inner wall boundary condition)
- Axial stress: mechanical load / metal area + optional closed-end piston effect
- Von Mises: `σ_VME = √(σ_θ² + σ_a² + σ_r² - σ_θσ_a - σ_aσ_r - σ_θσ_r)`

**Reference capacities (approximate, not substitutes for full API 5C3 analysis):**
- Burst: Barlow × 87.5% wall tolerance factor
- Collapse: yield-strength collapse regime only (API 5C3 simplified)
- Tension: `Yp × As`

**Disclaimer:** For engineering reference only. Critical applications require qualified engineer review.

## Development Branch

Active branch: `claude/create-claude-docs-8fRV2`

## Key Implementation Notes

- All logic is in the `calculate()` function in `index.html` (~line 461)
- Wall thickness is auto-computed from OD − ID on input change
- Custom yield strength is supported via the grade dropdown
- The closed-end checkbox toggles the pressure piston effect on axial stress
- Utilization thresholds: <80% = PASS (green), 80–100% = CAUTION (amber), ≥100% = FAIL (red)
