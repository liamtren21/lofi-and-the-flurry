/** Developer-authored inline SVG icons for engine Buttons. */
export const SOUND_ON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
export const SOUND_OFF_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
export const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>';

/**
 * Thin gold line drawings for the night's report (developer-authored, `currentColor`): a lantern, a briar, the Gloam,
 * a candle snuffed into the dark, a gust.
 */
const line = (body: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const LANTERN_ICON = line('<path d="M12 1.8v2.4"/><path d="M8.2 6h7.6l-1.1 1.8H9.3z"/><rect x="8.4" y="7.8" width="7.2" height="9" rx="1.6"/><path d="M12 10.4c1.2 1.3 1.2 2.7 0 3.5c-1.2-.8-1.2-2.2 0-3.5z" fill="currentColor" stroke="none"/><path d="M7.6 16.8h8.8l-1.2 2H8.8z"/>');
export const THORN_ICON = line('<path d="M2.8 18c3.8-.6 5.6-6.2 9-7.2s5.4 2.4 9.4.4"/><path d="M6.6 14.6l-2.2-1.4"/><path d="M10.2 11.4l-.6-2.6"/><path d="M14.4 11.2l1.8-1.9"/><path d="M18.4 12.1l.9 2.4"/>');
export const GLOAM_ICON = line('<ellipse cx="12" cy="14.2" rx="3.2" ry="3.6"/><circle cx="12" cy="9" r="1.9"/><path d="M9.2 12.4L5.4 9.6L3.2 11.4"/><path d="M9 14.6L4.6 14.2L2.8 16.6"/><path d="M14.8 12.4L18.6 9.6L20.8 11.4"/><path d="M15 14.6L19.4 14.2L21.2 16.6"/><circle cx="11.2" cy="8.7" r=".5" fill="currentColor"/><circle cx="12.8" cy="8.7" r=".5" fill="currentColor"/>');
export const DARK_ICON = line('<rect x="8.6" y="12.2" width="6.8" height="8.4" rx="1.6"/><path d="M12 12.2v-2"/><path d="M12 8.6c-1.8-1.3 1.6-2.4-.2-4.3"/><path d="M14.2 7.4c1-1 .1-2.1-.8-2.9"/>');
export const WIND_ICON = line('<path d="M3 9.2h10.6a2.8 2.8 0 1 0-2.8-2.8"/><path d="M3 13h14.8a2.8 2.8 0 1 1-2.8 2.8"/><path d="M3 16.8h6.4"/>');
/** A keepsake's locket on its ring (the sticker book, the report). */
export const KEEPSAKE_ICON = line('<path d="M12 3.6v2"/><circle cx="12" cy="7.3" r="1.7"/><circle cx="12" cy="14.6" r="5.6"/><circle cx="12" cy="14.6" r="1.6" fill="currentColor" stroke="none"/>');

/** The title's quieter actions, as medallions (Oct 12 2026, Ricardo: the menu was "text heavy… add icons for better scanning"). */
export const BOARDS_ICON = line('<path d="M8 3.8h8v4.8a4 4 0 0 1-8 0z"/><path d="M8 5.4H5.4a2.7 2.7 0 0 0 3 3.7"/><path d="M16 5.4h2.6a2.7 2.7 0 0 1-3 3.7"/><path d="M12 12.6v3.2"/><path d="M8.4 20.2h7.2l-.9-4.4H9.3z"/>');
/** The leaderboards' own: tonight's (a crescent and a star) and the dawn's (the sun coming up over the woods). */
export const MOON_ICON = line('<path d="M14.8 3.8a8.4 8.4 0 1 0 5.4 13.4a6.8 6.8 0 0 1-5.4-13.4z"/><path d="M18.6 3.4v3.2"/><path d="M17 5h3.2"/>');
export const SUNRISE_ICON = line('<path d="M2.8 17.4h18.4"/><path d="M6.8 17.4a5.2 5.2 0 0 1 10.4 0"/><path d="M12 5.6v2.6"/><path d="M5.2 9.2l1.8 1.8"/><path d="M18.8 9.2L17 11"/><path d="M7.2 20.6h9.6"/>');
export const HOW_TO_ICON = line('<circle cx="12" cy="12" r="8.6"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.2 1-1.2 1.9v.5"/><circle cx="12" cy="16.9" r=".8" fill="currentColor" stroke="none"/>');
export const STORY_ICON = line('<path d="M12 6.6C10 5.2 7.2 4.8 3.6 5.2v12.6c3.6-.4 6.4 0 8.4 1.4c2-1.4 4.8-1.8 8.4-1.4V5.2c-3.6-.4-6.4 0-8.4 1.4z"/><path d="M12 6.6v12.6"/>');
export const NEW_GAME_ICON = line('<path d="M5.2 12.4a6.8 6.8 0 1 0 2-5.2"/><path d="M5 3.8v3.8h3.8"/><path d="M12 9.2c1.3 1.4 1.3 2.9 0 3.8c-1.3-.9-1.3-2.4 0-3.8z" fill="currentColor" stroke="none"/>');
/** The pause's and a lost hour's medallions: the controls (a pad), the settings (three sliders), the hour's ledger (a page of lines). */
export const CONTROLS_ICON = line('<path d="M7.4 7.8h9.2a4.6 4.6 0 0 1 4.4 3.3l1 3.8a2.6 2.6 0 0 1-4.4 2.4l-1.8-2h-7.6l-1.8 2a2.6 2.6 0 0 1-4.4-2.4l1-3.8a4.6 4.6 0 0 1 4.4-3.3z"/><path d="M7.8 10.6v3.2"/><path d="M6.2 12.2h3.2"/><circle cx="15.6" cy="11" r=".95" fill="currentColor" stroke="none"/><circle cx="17.6" cy="13.2" r=".95" fill="currentColor" stroke="none"/>');
export const SETTINGS_ICON = line('<path d="M4 6.6h9.4"/><path d="M17.6 6.6H20"/><circle cx="15.5" cy="6.6" r="2.1"/><path d="M4 12h2.6"/><path d="M10.8 12H20"/><circle cx="8.7" cy="12" r="2.1"/><path d="M4 17.4h8"/><path d="M16.2 17.4H20"/><circle cx="14.1" cy="17.4" r="2.1"/>');
export const LEDGER_ICON = line('<path d="M6.2 3.4h8.6l3 3v14.2H6.2z"/><path d="M14.8 3.4v3h3"/><path d="M8.9 10.4h6.2"/><path d="M8.9 13.6h6.2"/><path d="M8.9 16.8h3.8"/>');
/** A report's other medallions: share the night (out of its box) and the credits (a quill). */
export const SHARE_ICON = line('<path d="M12 14.4V3.8"/><path d="M8.2 7.4L12 3.6l3.8 3.8"/><path d="M8.4 10.2H6.4v10h11.2v-10h-2"/>');
export const CREDITS_ICON = line('<path d="M19.8 4.2c-6.2.4-10.8 5-12 11.4l-1.2 4"/><path d="M8.6 13.8c3.6.2 6.8-1.8 8.4-4.8"/><path d="M11 10.4c2.2-.2 4.2-1.2 5.6-3"/><path d="M4.2 20.2h7.4"/>');
