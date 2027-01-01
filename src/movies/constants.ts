export const SPAWN_LOOKAHEAD = 140;
export const CULL_BEHIND = 40;
export const WAVE_DEPTH = 28;
export const CARDS_PER_WAVE = 7;
export const MAX_CARDS = 200;
/** Waves built per frame, so a sharp turn never has to build a whole region at once. */
export const WAVES_PER_FRAME = 2;
export const PARALLAX_RANGE = 1.5;
export const BASE_SPREAD_X = 32;
export const BASE_SPREAD_Y = 22;
export const EVAL_THRESHOLD = 2;

/** Cards are fully swallowed by the dark at this distance and are not drawn beyond it. */
export const FOG_FAR = 104;

/** How far in front of a card the camera stops. */
export const INSPECT_DISTANCE = 14;

/** Units travelled per pixel of wheel delta. */
export const WHEEL_DISTANCE = 0.05;
/** How quickly wheel momentum bleeds off, per second. */
export const WHEEL_FRICTION = 4.5;
export const MAX_THRUST = 260;
/** Units per second with the throttle held down. */
export const CRUISE_SPEED = 24;
export const STRAFE_SPEED = 12;
/** Sideways drift per unit travelled when steering off-centre. */
export const DRIFT_X = 0.55;
export const DRIFT_Y = 0.35;
