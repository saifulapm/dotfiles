// The low-battery warning: once at 10% or less while discharging, armed again only once the charge passes 15%, so one hovering at 10%, or a charger that flickers at a low charge, warns once.
export function lowBattery(armed, fraction, discharging) {
  if (fraction > 0.15) return { warn: false, armed: true };
  if (armed && discharging && fraction <= 0.1) return { warn: true, armed: false };
  return { warn: false, armed };
}
