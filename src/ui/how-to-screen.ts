import * as ENGINE from '@gnsx/genesys.js';
import type { ControlKind } from './hud.js';
import { MotionScreen } from './motion-screen.js';
import type { PadFamily } from './pad-names.js';
import { baseOptions } from './ui-parts.js';
import { bindGuide } from './valley-guide.js';

interface HowToOptions extends ENGINE.BaseUIComponentOptions { onTurn?:()=>void; onClose?: () => void }

export class HowToScreen extends MotionScreen<HowToOptions> {
  private guide?:ReturnType<typeof bindGuide>;
  protected override getAssetPaths(): { templatePath: string; stylesPath: string } {
    return { templatePath: '@project/assets/ui/candle/howto.html', stylesPath: '@project/assets/ui/candle/howto.css' };
  }
  protected override getDefaultOptions(): Required<HowToOptions> { return { ...baseOptions(), onTurn:()=>undefined, onClose: () => undefined }; }
  protected override getInitialData(): Record<string, unknown> { return {}; }

  protected override async onInitialize(): Promise<void> {
    const root=this.layout?.querySelector('[data-howto]') as HTMLElement|null;
    if(root)this.guide=bindGuide(root,()=>this.options.onTurn(),()=>this.options.onClose());
  }
  open(kind:ControlKind,family:PadFamily){
    this.guide?.open(kind,family);
    this.show();
  }
  back(){return this.getIsVisible() && !!this.guide?.back()}
  close(){this.hide()}
  protected override onDestroy(){this.guide=undefined}
}
