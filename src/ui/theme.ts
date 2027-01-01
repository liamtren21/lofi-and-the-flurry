import * as ENGINE from '@gnsx/genesys.js';
import { baseOptions } from './ui-parts.js';

/** Installs the shared Kottar stylesheet (font, palette, button restyle, motion) once for every screen. */
export class CandleTheme extends ENGINE.BaseUIComponent<ENGINE.BaseUIComponentOptions> {
  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/theme.html', stylesPath: '@project/assets/ui/candle/theme.css' };
  }

  protected override getDefaultOptions(): Required<ENGINE.BaseUIComponentOptions> {
    return baseOptions();
  }

  protected override getInitialData(): Record<string, unknown> { return {}; }

  /** Resolves once Baloo 2 is usable, so the first title frame never flashes a fallback font. */
  async fontsReady(timeoutMs = 2500): Promise<void> {
    const fonts = document.fonts;
    if (!fonts) return;
    const load = Promise.all([fonts.load('700 32px KottarBaloo'), fonts.load('600 32px KottarBaloo')]).then(() => undefined);
    await Promise.race([load.catch(() => undefined), new Promise<void>(resolve => setTimeout(resolve, timeoutMs))]);
  }
}
