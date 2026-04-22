# Kick Tolerance

## Definition

Kick tolerance is the maximum volume (or equivalent mud weight increase) of formation fluid influx that can safely enter the wellbore, be shut in, and be circulated out without exceeding the fracture pressure at the weakest exposed formation — typically the casing shoe.

It is a primary well-control safety parameter calculated before drilling each hole section and updated continuously as the well deepens.

---

## Why It Matters

- Prevents lost circulation caused by exceeding formation fracture pressure while circulating out a kick.
- Defines the operational envelope within which the drilling crew can safely respond to a well control event.
- Guides decisions on casing setting depths, mud weight selection, and well-control procedures.
- Required by most regulatory bodies and operator well-control standards.

---

## Key Concepts

| Term | Description |
|------|-------------|
| **Kick** | Unplanned influx of formation fluid (gas, oil, or water) into the wellbore |
| **MAASP** | Maximum Allowable Annular Surface Pressure — maximum pressure the casing shoe can sustain without fracturing |
| **FIT / LOT** | Formation Integrity Test / Leak-Off Test — measured fracture or integrity pressure at the shoe |
| **Influx gradient** | Pressure gradient of the kick fluid (gas ≈ 0.1 psi/ft, oil ≈ 0.3–0.35 psi/ft, water ≈ 0.43–0.46 psi/ft) |
| **Pit gain** | Volume of kick fluid that has entered the wellbore, measured at surface |
| **KMW** | Kill mud weight — mud weight required to balance formation pressure |
| **ECD** | Equivalent Circulating Density — effective mud weight seen by the formation during circulation |

---

## Calculation

### Step 1 — Maximum Allowable Annular Surface Pressure (MAASP)

```
MAASP = (Fracture gradient - Current mud weight) × 0.052 × Shoe TVD
```

- Fracture gradient and mud weight in ppg (lb/gal)
- Shoe TVD in feet
- Result in psi

### Step 2 — Kick Tolerance (volume-based)

For a gas kick (worst case), using the simplified single-bubble method:

```
KT (bbl) = MAASP × Annular capacity at shoe (bbl/ft)
            ─────────────────────────────────────────
            (KMW - Gas gradient / 0.052) × 0.052
```

Or, more commonly expressed as an equivalent mud-weight margin:

```
KT (ppg) = MAASP / (0.052 × Current TVD)
```

### Step 3 — Kill Mud Weight

```
KMW = Pore pressure (psi) / (0.052 × TVD)
```

### Worked Example

| Parameter | Value |
|-----------|-------|
| Shoe TVD | 8,000 ft |
| Fracture gradient at shoe | 14.5 ppg |
| Current mud weight | 12.0 ppg |
| Annular capacity at shoe | 0.0775 bbl/ft |
| Gas gradient | 0.1 psi/ft |

```
MAASP = (14.5 - 12.0) × 0.052 × 8,000 = 1,040 psi

KT (bbl) = (1,040 × 0.0775) / ((12.0 - 0.1/0.052) × 0.052)
         = 80.6 / ((12.0 - 1.92) × 0.052)
         = 80.6 / 0.524
         ≈ 154 bbl
```

A pit gain exceeding ~154 bbl of gas would risk fracturing the shoe during kill operations under these conditions.

---

## Factors That Reduce Kick Tolerance

1. **Deeper drilling** below the shoe — increases the height a gas kick can migrate, reducing the pressure margin.
2. **Narrow pore-fracture gradient window** — common in deepwater or depleted reservoirs.
3. **High mud weight** — less headroom before reaching fracture gradient.
4. **Large annular diameter** — a given volume of gas occupies more annular height, exerting more pressure.
5. **Low shoe integrity (FIT/LOT)** — weak cement bond or naturally weak formations at the shoe.
6. **Gas kick** — gas has the lowest gradient, meaning it imposes the highest annular pressure per unit volume.

---

## Operational Guidelines

### Minimum Acceptable Kick Tolerance
Most operators set a minimum kick tolerance of **20–50 bbl** (or an equivalent mud-weight margin of **0.5 ppg**) before drilling ahead. Below this threshold, casing or a liner must be set.

### Continuous Monitoring
- Recalculate kick tolerance every time mud weight is changed, a new FIT/LOT is performed, or the well deepens significantly.
- Update KMW whenever a new pore pressure interpretation is available (e.g., after gas shows, d-exponent changes, or formation pressure tests).

### Shut-in Procedure
1. Pick up off bottom.
2. Close the BOP (recommended: hard shut-in for most operations).
3. Record SICP (shut-in casing pressure) and SIDPP (shut-in drill-pipe pressure).
4. Calculate pit gain and compare to pre-calculated kick tolerance.
5. Initiate kill method (Driller's Method or Wait-and-Weight) within the approved kick tolerance envelope.

### When Kick Tolerance Is Exceeded
- Do not attempt a conventional circulate-and-kill without evaluating risk of lost circulation.
- Consider volumetric control or dynamic kill.
- Notify company man, well-control engineer, and regulatory authority as required.

---

## Kick Tolerance vs. Well Depth (Typical Trend)

```
Kick Tolerance (bbl)
      ^
 200  |  *
      |    *
 150  |      *
      |         *
 100  |              *
      |                    *
  50  |                           *
      |                                  *
   0  +-------------------------------------> TVD
      Shoe        Mid-section         TD
```

Kick tolerance generally decreases as the well deepens below the casing shoe because the gas column height grows and the annular pressure at the shoe increases for any given pit gain.

---

## Regulatory & Industry References

- **API RP 96** — Deepwater Well Design and Construction
- **API RP 59** — Well Control Operations
- **IADC Well Control Manual** — Chapter on Kick Tolerance and Influx Management
- **NORSOK D-010** — Well Integrity in Drilling and Well Operations (Norwegian standard)
- **BSEE 30 CFR Part 250** — US Gulf of Mexico drilling regulations

---

## Quick-Reference Summary

| Check | Pass Criterion |
|-------|----------------|
| Kick tolerance ≥ minimum threshold | ≥ 20–50 bbl (operator-defined) |
| MAASP > 0 | Current MW < Fracture gradient at shoe |
| Pit gain < KT before shut-in | Well shut in within tolerance |
| KMW ≤ Fracture gradient at shoe | Kill mud will not fracture formation |
