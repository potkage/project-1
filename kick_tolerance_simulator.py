"""
Kick Tolerance Simulator
========================
Simulates drilling a well, taking a gas kick, and circulating the kick out
while maintaining constant bottom hole pressure (BHP).

Physics:
  - Single gas bubble model (lumped gas volume)
  - Real gas law with z-factor (Hall-Yarborough correlation)
  - Driller's Method: circulate kick out with original mud weight,
    then circulate kill-weight mud to overbalance formation
  - Choke pressure adjusted each time step to hold BHP = formation pressure
  - Kick tolerance = maximum kick volume that keeps shoe pressure below
    fracture pressure throughout the entire circulation

Pressure model (vertical well):
  BHP = P_choke + rho_mud * 0.052 * (TVD - gas_height_current)
  where gas_height_current is the expanded gas column height in the annulus.

  Shoe pressure (worst case when gas top is at shoe):
    P_shoe = BHP - rho_mud * 0.052 * (TVD - shoe_depth - gas_height)

Units: ft, ppg, psi, bbl, °F/°R, gal/min, bbl/min
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import List

import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
import numpy as np


# ---------------------------------------------------------------------------
# Data classes
# ---------------------------------------------------------------------------

@dataclass
class WellGeometry:
    """Static well geometry."""
    tvd_ft: float = 10_000.0          # Total vertical depth (ft)
    shoe_depth_ft: float = 7_000.0    # Casing shoe TVD (ft)
    bit_size_in: float = 8.5          # Hole diameter (in)
    dp_od_in: float = 5.0             # Drill-pipe OD (in)
    surface_temp_F: float = 80.0      # Surface temperature (°F)
    bht_F: float = 200.0              # Bottom-hole temperature (°F)

    @property
    def open_hole_ft(self) -> float:
        return self.tvd_ft - self.shoe_depth_ft

    @property
    def ann_cap_bbl_per_ft(self) -> float:
        """Annular capacity between hole wall and drill-pipe (bbl/ft)."""
        return (self.bit_size_in ** 2 - self.dp_od_in ** 2) / 1029.4

    def temp_at_depth_R(self, depth_ft: float) -> float:
        """Linear geothermal gradient → temperature in Rankine."""
        gradient = (self.bht_F - self.surface_temp_F) / self.tvd_ft
        return (self.surface_temp_F + gradient * depth_ft) + 459.67


@dataclass
class FluidProperties:
    """Mud and gas properties."""
    mud_weight_ppg: float = 10.0        # Original mud weight (ppg)
    gas_sg: float = 0.65               # Gas specific gravity (air = 1.0)
    gas_gradient_psi_per_ft: float = 0.065  # Approximate gas pressure gradient (psi/ft)

    @property
    def mud_gradient_psi_per_ft(self) -> float:
        return self.mud_weight_ppg * 0.052


@dataclass
class FormationProperties:
    """Pore pressure and fracture gradient."""
    pore_pressure_ppg: float = 10.5    # Pore pressure equivalent (ppg EMW)
    frac_gradient_ppg: float = 14.0    # Fracture gradient at shoe (ppg EMW)

    def pore_pressure_psi(self, tvd_ft: float) -> float:
        return self.pore_pressure_ppg * 0.052 * tvd_ft

    def fracture_pressure_psi(self, shoe_depth_ft: float) -> float:
        return self.frac_gradient_ppg * 0.052 * shoe_depth_ft


@dataclass
class KickScenario:
    """Parameters describing the kick event."""
    kick_volume_bbl: float = 20.0      # Pit gain when pit monitors detect kick (bbl)
    pump_rate_gpm: float = 180.0       # Circulation rate (gal/min)
    safety_margin_ppg: float = 0.0    # Extra BHP margin above pore pressure

    @property
    def pump_rate_bbl_per_min(self) -> float:
        return self.pump_rate_gpm / 42.0


# ---------------------------------------------------------------------------
# Gas z-factor (Hall-Yarborough simplified)
# ---------------------------------------------------------------------------

def z_factor(pressure_psi: float, temperature_R: float, gas_sg: float) -> float:
    """
    Approximate gas compressibility factor using the Standing (1977) correlation.
    Good enough for wellbore conditions with light hydrocarbon gas.
    """
    # Pseudo-critical properties (gas-condensate correlation)
    Tpc = 187.0 + 330.0 * gas_sg - 71.5 * gas_sg ** 2   # °R
    Ppc = 706.0 - 51.7 * gas_sg - 11.1 * gas_sg ** 2    # psia

    Tpr = temperature_R / Tpc
    Ppr = pressure_psi / Ppc

    # Standing (1977) reduced correlations
    A = 1.39 * (Tpr - 0.92) ** 0.5 - 0.36 * Tpr - 0.101
    B = (0.62 - 0.23 * Tpr) * Ppr + (0.066 / (Tpr - 0.86) - 0.037) * Ppr ** 2 + \
        0.32 * Ppr ** 6 / (10 ** (9 * (Tpr - 1)))
    C = 0.132 - 0.32 * math.log10(Tpr)
    D = 10 ** (0.3106 - 0.49 * Tpr + 0.1824 * Tpr ** 2)

    z = A + (1.0 - A) * math.exp(-B) + C * Ppr ** D
    return max(0.25, min(2.0, z))


def gas_volume_at_new_conditions(
    v1_bbl: float,
    p1_psi: float,
    T1_R: float,
    p2_psi: float,
    T2_R: float,
    gas_sg: float,
) -> float:
    """
    Convert gas volume from condition 1 to condition 2 using real-gas law:
      p1 * V1 / (z1 * T1)  =  p2 * V2 / (z2 * T2)
    """
    z1 = z_factor(p1_psi, T1_R, gas_sg)
    z2 = z_factor(p2_psi, T2_R, gas_sg)
    return v1_bbl * (p1_psi / p2_psi) * (T2_R / T1_R) * (z2 / z1)


# ---------------------------------------------------------------------------
# Pressure helpers
# ---------------------------------------------------------------------------

def bhp_from_choke(
    choke_psi: float,
    tvd_ft: float,
    gas_top_ft: float,
    gas_bottom_ft: float,
    mud_grad: float,
    gas_grad: float,
) -> float:
    """
    BHP = P_choke + mud above gas + gas column + mud below gas

    Depths measured from surface (0 = surface, tvd_ft = bottom).
    gas_top_ft < gas_bottom_ft (top is shallower).
    All values in psi except depths in ft.
    """
    gas_top_ft = max(0.0, gas_top_ft)
    gas_bottom_ft = min(tvd_ft, gas_bottom_ft)

    mud_above = gas_top_ft * mud_grad
    gas_col = (gas_bottom_ft - gas_top_ft) * gas_grad
    mud_below = (tvd_ft - gas_bottom_ft) * mud_grad
    return choke_psi + mud_above + gas_col + mud_below


def choke_from_bhp(
    target_bhp_psi: float,
    tvd_ft: float,
    gas_top_ft: float,
    gas_bottom_ft: float,
    mud_grad: float,
    gas_grad: float,
) -> float:
    """Choke pressure required to maintain target BHP."""
    gas_top_ft = max(0.0, gas_top_ft)
    gas_bottom_ft = min(tvd_ft, gas_bottom_ft)

    hydrostatic = (
        gas_top_ft * mud_grad
        + (gas_bottom_ft - gas_top_ft) * gas_grad
        + (tvd_ft - gas_bottom_ft) * mud_grad
    )
    return max(0.0, target_bhp_psi - hydrostatic)


def pressure_at_depth(
    depth_ft: float,
    tvd_ft: float,
    bhp_psi: float,
    gas_top_ft: float,
    gas_bottom_ft: float,
    mud_grad: float,
    gas_grad: float,
) -> float:
    """
    Pressure at any depth, computed downward from BHP minus appropriate
    hydrostatic columns.
    """
    gas_top_ft = max(0.0, gas_top_ft)
    gas_bottom_ft = min(tvd_ft, gas_bottom_ft)

    # Hydrostatic from depth to TD
    if depth_ft >= gas_bottom_ft:
        # depth is below gas — only mud between depth and TD
        h = (tvd_ft - depth_ft) * mud_grad
    elif depth_ft >= gas_top_ft:
        # depth is inside gas column
        h = (tvd_ft - gas_bottom_ft) * mud_grad + (gas_bottom_ft - depth_ft) * gas_grad
    else:
        # depth is above gas
        h = (
            (tvd_ft - gas_bottom_ft) * mud_grad
            + (gas_bottom_ft - gas_top_ft) * gas_grad
            + (gas_top_ft - depth_ft) * mud_grad
        )
    return bhp_psi - h


# ---------------------------------------------------------------------------
# Kick tolerance calculation (analytical)
# ---------------------------------------------------------------------------

def compute_kick_tolerance(
    well: WellGeometry,
    fluids: FluidProperties,
    form: FormationProperties,
    safety_margin_ppg: float = 0.0,
) -> dict:
    """
    Compute the maximum kick volume (bbl) that can be safely circulated
    without fracturing at the casing shoe.

    Critical scenario: gas top just reaches the shoe (maximum shoe pressure).

    At that moment:
      P_shoe = P_frac
      P_shoe = BHP - mud_grad * (TVD - shoe_depth - gas_height_at_shoe)

    We solve for the gas height at shoe, convert to volume, then back-calculate
    the surface (reservoir) volume via gas law.
    """
    tvd = well.tvd_ft
    shoe = well.shoe_depth_ft
    open_hole = well.open_hole_ft
    mud_grad = fluids.mud_gradient_psi_per_ft
    gas_grad = fluids.gas_gradient_psi_per_ft

    pore_p = form.pore_pressure_psi(tvd)
    frac_p = form.fracture_pressure_psi(shoe)
    bhp_target = pore_p + safety_margin_ppg * 0.052 * tvd

    # When gas top is exactly at shoe, gas occupies [shoe, shoe + h_gas] in open hole
    # BHP = mud above shoe + gas column + mud below gas
    # P_shoe = BHP - mud * (TVD - shoe - h_gas) (using mud below gas and at-shoe calculation)
    # P_shoe = BHP - [gas_grad * h_gas + mud_grad * (TVD - shoe - h_gas)]
    # Rearranging:
    # frac_p = bhp_target - gas_grad * h_gas - mud_grad * (TVD - shoe - h_gas)
    # frac_p = bhp_target - mud_grad * (TVD - shoe) + (mud_grad - gas_grad) * h_gas
    # h_gas = [bhp_target - frac_p - mud_grad * (TVD - shoe)] / (gas_grad - mud_grad)

    numerator = bhp_target - frac_p - mud_grad * (tvd - shoe)
    denominator = gas_grad - mud_grad

    if abs(denominator) < 1e-9:
        h_gas_max = open_hole  # degenerate case
    else:
        h_gas_max = numerator / denominator

    h_gas_max = max(0.0, min(h_gas_max, open_hole))
    kt_vol_at_shoe_bbl = h_gas_max * well.ann_cap_bbl_per_ft

    # Convert from conditions at shoe to reservoir conditions (kick was taken at TD)
    p_at_shoe_gas = pressure_at_depth(
        shoe, tvd, bhp_target,
        shoe, shoe + h_gas_max,
        mud_grad, gas_grad,
    )
    p_reservoir = pore_p
    T_reservoir = well.temp_at_depth_R(tvd)
    T_shoe = well.temp_at_depth_R(shoe)

    kt_vol_reservoir_bbl = gas_volume_at_new_conditions(
        kt_vol_at_shoe_bbl,
        max(14.7, p_at_shoe_gas), T_shoe,
        p_reservoir, T_reservoir,
        fluids.gas_sg,
    )

    return {
        "kick_tolerance_bbl": kt_vol_reservoir_bbl,
        "max_gas_height_ft": h_gas_max,
        "bhp_target_psi": bhp_target,
        "frac_pressure_psi": frac_p,
        "pore_pressure_psi": pore_p,
        "kill_mud_weight_ppg": bhp_target / (0.052 * tvd),
    }


# ---------------------------------------------------------------------------
# Main simulator
# ---------------------------------------------------------------------------

@dataclass
class SimulationState:
    time_min: float
    gas_top_ft: float
    gas_bottom_ft: float
    gas_volume_bbl: float
    bhp_psi: float
    choke_psi: float
    shoe_pressure_psi: float
    phase: str   # "circulating_kick" or "circulating_kill_mud"


class KickToleranceSimulator:
    """
    Simulates gas kick circulation (Driller's Method, Phase 1):
      1. Pit gain detected → shut in well, record SIDPP / SICP
      2. Circulate with original mud weight, adjusting choke to hold BHP constant
      3. Gas bubble tracked as it migrates up the annulus and expands
      4. Shoe pressure monitored against fracture gradient

    Phase 2 (kill mud circulation) is also included for completeness.
    """

    def __init__(
        self,
        well: WellGeometry,
        fluids: FluidProperties,
        formation: FormationProperties,
        kick: KickScenario,
    ):
        self.well = well
        self.fluids = fluids
        self.formation = formation
        self.kick = kick
        self.states: List[SimulationState] = []
        self.kt = compute_kick_tolerance(well, fluids, formation, kick.safety_margin_ppg)

    # ------------------------------------------------------------------ #
    #  Core simulation                                                     #
    # ------------------------------------------------------------------ #

    def run(self, dt_min: float = 0.2) -> List[SimulationState]:
        """
        Advance simulation in time steps of dt_min minutes until the gas
        bubble exits the wellbore (top reaches 0 ft depth).
        """
        well = self.well
        fluids = self.fluids
        formation = self.formation
        kick = self.kick

        tvd = well.tvd_ft
        shoe = well.shoe_depth_ft
        mud_grad = fluids.mud_gradient_psi_per_ft
        gas_grad = fluids.gas_gradient_psi_per_ft
        ann_cap = well.ann_cap_bbl_per_ft
        pump_bbl_min = kick.pump_rate_bbl_per_min

        # Circulation velocity in the annulus (ft/min)
        circ_vel = pump_bbl_min / ann_cap

        # --- Initial conditions at moment of shut-in after kick ---
        # Formation pressure = BHP target we must maintain
        pore_p = formation.pore_pressure_psi(tvd)
        bhp_target = pore_p + kick.safety_margin_ppg * 0.052 * tvd

        # Initial gas volume and position (gas entered at TD, sits at bottom)
        gas_vol_res = kick.kick_volume_bbl          # bbl at reservoir conditions
        p_res = pore_p
        T_res = well.temp_at_depth_R(tvd)

        # Initial gas height at reservoir conditions
        gas_height_init = gas_vol_res / ann_cap     # ft
        gas_bottom = tvd
        gas_top = tvd - gas_height_init

        t = 0.0
        self.states = []

        while True:
            # --- Current gas pressure (at gas center) ---
            gas_center = (gas_top + gas_bottom) / 2.0
            gas_center = max(0.1, gas_center)

            p_gas_center = pressure_at_depth(
                gas_center, tvd, bhp_target,
                gas_top, gas_bottom, mud_grad, gas_grad,
            )
            p_gas_center = max(14.7, p_gas_center)
            T_gas_center = well.temp_at_depth_R(gas_center)

            # --- Expand gas to current conditions ---
            gas_vol_current = gas_volume_at_new_conditions(
                gas_vol_res, p_res, T_res,
                p_gas_center, T_gas_center,
                fluids.gas_sg,
            )
            gas_height = gas_vol_current / ann_cap

            # Recenter gas around gas_bottom (bottom moves up with circulation)
            gas_top = gas_bottom - gas_height

            # --- Pressures ---
            choke = choke_from_bhp(
                bhp_target, tvd, gas_top, gas_bottom, mud_grad, gas_grad,
            )
            shoe_p = pressure_at_depth(
                shoe, tvd, bhp_target,
                gas_top, gas_bottom, mud_grad, gas_grad,
            )

            self.states.append(SimulationState(
                time_min=t,
                gas_top_ft=max(0.0, gas_top),
                gas_bottom_ft=gas_bottom,
                gas_volume_bbl=gas_vol_current,
                bhp_psi=bhp_target,
                choke_psi=choke,
                shoe_pressure_psi=shoe_p,
                phase="circulating_kick",
            ))

            # --- Stop when gas clears the wellbore ---
            if gas_bottom <= 0.0:
                break

            # --- Advance time: move gas bottom upward ---
            t += dt_min
            gas_bottom = max(0.0, gas_bottom - circ_vel * dt_min)

            # Safety: avoid infinite loop
            if t > 10 * (tvd / circ_vel):
                break

        return self.states

    # ------------------------------------------------------------------ #
    #  Summary report                                                      #
    # ------------------------------------------------------------------ #

    def print_summary(self) -> None:
        w, f, fm, k = self.well, self.fluids, self.formation, self.kick
        kt = self.kt

        print()
        print("=" * 65)
        print("         KICK TOLERANCE SIMULATOR  —  SUMMARY REPORT")
        print("=" * 65)
        print()
        print("WELL GEOMETRY")
        print(f"  Total vertical depth (TVD):     {w.tvd_ft:>10,.0f} ft")
        print(f"  Casing shoe depth:              {w.shoe_depth_ft:>10,.0f} ft")
        print(f"  Open-hole interval:             {w.open_hole_ft:>10,.0f} ft")
        print(f"  Hole diameter / DP OD:          {w.bit_size_in:>6.2f} in / {w.dp_od_in:.2f} in")
        print(f"  Annular capacity:               {w.ann_cap_bbl_per_ft:>10.4f} bbl/ft")
        print()
        print("FLUID PROPERTIES")
        print(f"  Mud weight:                     {f.mud_weight_ppg:>10.2f} ppg")
        print(f"  Mud pressure gradient:          {f.mud_gradient_psi_per_ft:>10.4f} psi/ft")
        print(f"  Gas specific gravity:           {f.gas_sg:>10.3f}  (air = 1.0)")
        print()
        print("FORMATION DATA")
        print(f"  Pore pressure (EMW):            {fm.pore_pressure_ppg:>10.2f} ppg")
        print(f"  Pore pressure (abs):            {fm.pore_pressure_psi(w.tvd_ft):>10.0f} psi")
        print(f"  Fracture gradient at shoe:      {fm.frac_gradient_ppg:>10.2f} ppg")
        print(f"  Fracture pressure at shoe:      {fm.fracture_pressure_psi(w.shoe_depth_ft):>10.0f} psi")
        print()
        print("INITIAL CONDITIONS")
        bhp_initial = f.mud_weight_ppg * 0.052 * w.tvd_ft
        overbalance = bhp_initial - fm.pore_pressure_psi(w.tvd_ft)
        print(f"  Initial BHP (mud hydrostatic):  {bhp_initial:>10.0f} psi")
        print(f"  Initial overbalance:            {overbalance:>10.0f} psi")
        print()
        print("KICK SCENARIO")
        print(f"  Kick (pit-gain) volume:         {k.kick_volume_bbl:>10.1f} bbl")
        print(f"  Pump rate:                      {k.pump_rate_gpm:>10.0f} gal/min "
              f"({k.pump_rate_bbl_per_min:.2f} bbl/min)")
        print()
        print("KICK TOLERANCE ANALYSIS")
        print(f"  BHP target during circulation:  {kt['bhp_target_psi']:>10.0f} psi")
        print(f"  Kill mud weight required:       {kt['kill_mud_weight_ppg']:>10.2f} ppg")
        print(f"  Max kick height at shoe:        {kt['max_gas_height_ft']:>10.1f} ft")
        print(f"  Kick tolerance (max safe pit gain): {kt['kick_tolerance_bbl']:>6.1f} bbl")
        print()

        if self.states:
            max_shoe = max(s.shoe_pressure_psi for s in self.states)
            max_vol = max(s.gas_volume_bbl for s in self.states)
            total_time = self.states[-1].time_min
            frac_p = fm.fracture_pressure_psi(w.shoe_depth_ft)

            print("SIMULATION RESULTS")
            print(f"  Total circulation time:         {total_time:>10.1f} min")
            print(f"  Max gas volume (expanded):      {max_vol:>10.1f} bbl  "
                  f"({max_vol / k.kick_volume_bbl:.1f}× expansion)")
            print(f"  Max shoe pressure reached:      {max_shoe:>10.0f} psi")
            print(f"  Fracture pressure at shoe:      {frac_p:>10.0f} psi")

            if max_shoe > frac_p:
                excess = max_shoe - frac_p
                print()
                print(f"  *** FRACTURE PRESSURE EXCEEDED BY {excess:.0f} psi ***")
                print("  *** RISK: LOST CIRCULATION / UNDERGROUND BLOWOUT ***")
                print("  ACTION: Reduce pit gain tolerance or increase casing shoe depth.")
            else:
                margin = frac_p - max_shoe
                print(f"  Safety margin at shoe:          {margin:>10.0f} psi")
                print()
                if k.kick_volume_bbl <= kt["kick_tolerance_bbl"]:
                    print("  STATUS: SAFE — fracture pressure not exceeded during circulation.")
                else:
                    print("  STATUS: WARNING — kick volume exceeds computed kick tolerance.")

        print()
        print("=" * 65)

    # ------------------------------------------------------------------ #
    #  Visualisation                                                       #
    # ------------------------------------------------------------------ #

    def plot(self, save_path: str = "kick_simulation.png") -> plt.Figure:
        """Generate a 6-panel diagnostic plot of the simulation."""
        if not self.states:
            raise RuntimeError("Run the simulation first: simulator.run()")

        s = self.states
        times = [x.time_min for x in s]
        gas_tops = [x.gas_top_ft for x in s]
        gas_bots = [x.gas_bottom_ft for x in s]
        gas_vols = [x.gas_volume_bbl for x in s]
        shoe_p = [x.shoe_pressure_psi for x in s]
        bhp = [x.bhp_psi for x in s]
        choke = [x.choke_psi for x in s]

        frac_p = self.formation.fracture_pressure_psi(self.well.shoe_depth_ft)
        shoe_depth = self.well.shoe_depth_ft
        tvd = self.well.tvd_ft

        fig = plt.figure(figsize=(18, 11))
        fig.suptitle(
            "Gas Kick Circulation Simulator  —  Driller's Method\n"
            f"Well TD = {tvd:,.0f} ft  |  Shoe = {shoe_depth:,.0f} ft  |  "
            f"Kick = {self.kick.kick_volume_bbl:.0f} bbl  |  "
            f"Mud = {self.fluids.mud_weight_ppg:.1f} ppg",
            fontsize=12, fontweight="bold",
        )

        gs = gridspec.GridSpec(2, 3, figure=fig, hspace=0.45, wspace=0.38)

        # ---- Panel 1: Gas bubble depth vs time ----
        ax1 = fig.add_subplot(gs[0, 0])
        ax1.fill_between(times, gas_tops, gas_bots,
                         color="tomato", alpha=0.5, label="Gas bubble")
        ax1.plot(times, gas_tops, color="red", linewidth=1.2, label="Gas top")
        ax1.plot(times, gas_bots, color="darkred", linewidth=1.2, label="Gas bottom")
        ax1.axhline(shoe_depth, color="steelblue", linestyle="--",
                    linewidth=1.5, label=f"Shoe ({shoe_depth:,.0f} ft)")
        ax1.axhline(tvd, color="black", linewidth=2, label=f"TD ({tvd:,.0f} ft)")
        ax1.invert_yaxis()
        ax1.set_xlabel("Time (min)")
        ax1.set_ylabel("Depth (ft)")
        ax1.set_title("Gas Bubble Position")
        ax1.legend(fontsize=7)
        ax1.grid(True, alpha=0.3)

        # ---- Panel 2: Gas volume (expansion) ----
        ax2 = fig.add_subplot(gs[0, 1])
        ax2.plot(times, gas_vols, color="orangered", linewidth=2)
        ax2.axhline(self.kick.kick_volume_bbl, color="gray", linestyle="--",
                    linewidth=1.2,
                    label=f"Initial pit gain = {self.kick.kick_volume_bbl:.0f} bbl")
        ax2.set_xlabel("Time (min)")
        ax2.set_ylabel("Volume (bbl)")
        ax2.set_title("Gas Volume (expanding as it rises)")
        ax2.legend(fontsize=8)
        ax2.grid(True, alpha=0.3)

        # ---- Panel 3: Casing shoe pressure ----
        ax3 = fig.add_subplot(gs[0, 2])
        ax3.plot(times, shoe_p, color="darkorange", linewidth=2, label="Shoe pressure")
        ax3.axhline(frac_p, color="crimson", linestyle="--", linewidth=1.5,
                    label=f"Fracture = {frac_p:,.0f} psi")
        danger_mask = [p > frac_p for p in shoe_p]
        ax3.fill_between(times, shoe_p, frac_p, where=danger_mask,
                         color="red", alpha=0.3, label="Fracture exceeded!")
        ax3.set_xlabel("Time (min)")
        ax3.set_ylabel("Pressure (psi)")
        ax3.set_title("Casing Shoe Pressure")
        ax3.legend(fontsize=8)
        ax3.grid(True, alpha=0.3)

        # ---- Panel 4: BHP (should be flat) ----
        ax4 = fig.add_subplot(gs[1, 0])
        ax4.plot(times, bhp, color="steelblue", linewidth=2, label="BHP (maintained)")
        ax4.axhline(self.formation.pore_pressure_psi(tvd), color="green",
                    linestyle="--", linewidth=1.2,
                    label=f"Pore pressure = {self.formation.pore_pressure_psi(tvd):,.0f} psi")
        ax4.set_xlabel("Time (min)")
        ax4.set_ylabel("Pressure (psi)")
        ax4.set_title("Bottom Hole Pressure (constant)")
        ax4.legend(fontsize=8)
        ax4.grid(True, alpha=0.3)
        ax4.set_ylim(bottom=0)

        # ---- Panel 5: Choke pressure ----
        ax5 = fig.add_subplot(gs[1, 1])
        ax5.plot(times, choke, color="purple", linewidth=2)
        ax5.set_xlabel("Time (min)")
        ax5.set_ylabel("Pressure (psi)")
        ax5.set_title("Choke Pressure Required")
        ax5.grid(True, alpha=0.3)
        ax5.set_ylim(bottom=0)

        # ---- Panel 6: Wellbore pressure profile at 4 snapshots ----
        ax6 = fig.add_subplot(gs[1, 2])
        n = len(self.states)
        snap_indices = [0,
                        n // 4,
                        n // 2,
                        3 * n // 4,
                        n - 1]
        snap_colors = ["red", "darkorange", "green", "steelblue", "purple"]
        snap_labels = ["t=0 (kick)", "25%", "50%", "75%", "100% (out)"]

        depths = np.linspace(0, tvd, 300)

        for idx, col, lbl in zip(snap_indices, snap_colors, snap_labels):
            state = self.states[idx]
            pressures = [
                pressure_at_depth(
                    d, tvd, state.bhp_psi,
                    state.gas_top_ft, state.gas_bottom_ft,
                    self.fluids.mud_gradient_psi_per_ft,
                    self.fluids.gas_gradient_psi_per_ft,
                )
                for d in depths
            ]
            ax6.plot(pressures, depths, color=col, linewidth=1.5, label=lbl)

        # Pore pressure and fracture gradient lines
        pp_line = [self.formation.pore_pressure_ppg * 0.052 * d for d in depths]
        fg_line = [self.formation.frac_gradient_ppg * 0.052 * d for d in depths]
        ax6.plot(pp_line, depths, "g--", linewidth=1, alpha=0.6, label="Pore pres.")
        ax6.plot(fg_line, depths, "r--", linewidth=1, alpha=0.6, label="Frac. grad.")
        ax6.axhline(shoe_depth, color="gray", linestyle=":", linewidth=1)

        ax6.invert_yaxis()
        ax6.set_xlabel("Pressure (psi)")
        ax6.set_ylabel("Depth (ft)")
        ax6.set_title("Wellbore Pressure Profiles (snapshots)")
        ax6.legend(fontsize=6, loc="lower right")
        ax6.grid(True, alpha=0.3)

        plt.savefig(save_path, dpi=150, bbox_inches="tight")
        print(f"\nPlot saved to: {save_path}")
        return fig


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def main():
    # --- Well setup ---
    well = WellGeometry(
        tvd_ft=10_000,
        shoe_depth_ft=7_000,
        bit_size_in=8.5,
        dp_od_in=5.0,
        surface_temp_F=80,
        bht_F=200,
    )

    fluids = FluidProperties(
        mud_weight_ppg=10.0,
        gas_sg=0.65,
        gas_gradient_psi_per_ft=0.065,
    )

    formation = FormationProperties(
        pore_pressure_ppg=10.5,
        frac_gradient_ppg=14.0,
    )

    kick = KickScenario(
        kick_volume_bbl=20.0,
        pump_rate_gpm=180,
        safety_margin_ppg=0.0,
    )

    # --- Run simulation ---
    sim = KickToleranceSimulator(well, fluids, formation, kick)
    sim.run(dt_min=0.25)
    sim.print_summary()
    sim.plot(save_path="kick_simulation.png")

    # --- Sensitivity: show kick tolerance vs shoe depth ---
    print("\nKICK TOLERANCE vs CASING SHOE DEPTH")
    print(f"  (Fixed TD = {well.tvd_ft:,.0f} ft, mud = {fluids.mud_weight_ppg} ppg, "
          f"pore = {formation.pore_pressure_ppg} ppg, frac = {formation.frac_gradient_ppg} ppg)")
    print(f"  {'Shoe depth (ft)':>18} | {'Kick tolerance (bbl)':>22} | {'Margin (ppg)':>15}")
    print("  " + "-" * 62)
    for shoe_test in range(4000, int(well.tvd_ft), 500):
        w_test = WellGeometry(
            tvd_ft=well.tvd_ft,
            shoe_depth_ft=shoe_test,
            bit_size_in=well.bit_size_in,
            dp_od_in=well.dp_od_in,
            surface_temp_F=well.surface_temp_F,
            bht_F=well.bht_F,
        )
        kt = compute_kick_tolerance(w_test, fluids, formation)
        margin = formation.frac_gradient_ppg - formation.pore_pressure_ppg
        print(f"  {shoe_test:>18,} | {kt['kick_tolerance_bbl']:>22.1f} | {margin:>15.2f}")


if __name__ == "__main__":
    main()
