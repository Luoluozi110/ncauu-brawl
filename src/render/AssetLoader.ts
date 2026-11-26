import { FIGHTER_LIST } from '../fighters/roster';
import { SpritePose } from '../combat/types';

export interface LoadedFighterImages {
  portrait: HTMLImageElement;
  ultimateSplash: HTMLImageElement;
  poses: Record<SpritePose, HTMLImageElement>;
  flashPoses: Record<SpritePose, HTMLCanvasElement>;
  ghostPoses: Record<SpritePose, HTMLCanvasElement>;
}

const ALL_POSES: SpritePose[] = ['idle', 'run', 'attack', 'skill', 'hit', 'knockdown'];

export class AssetLoader {
  private fighters = new Map<string, LoadedFighterImages>();

  public async loadAll(): Promise<void> {
    const tasks: Promise<void>[] = [];

    for (const def of FIGHTER_LIST) {
      tasks.push(
        (async () => {
          const [portrait, ultimateSplash, idle, run, attack, skill, hit, knockdown] =
            await Promise.all([
              this.loadImg(def.assets.portraitUrl),
              this.loadImg(def.assets.ultimateSplashUrl),
              this.loadImg(def.assets.poses.idle),
              this.loadImg(def.assets.poses.run),
              this.loadImg(def.assets.poses.attack),
              this.loadImg(def.assets.poses.skill),
              this.loadImg(def.assets.poses.hit),
              this.loadImg(def.assets.poses.knockdown),
            ]);

          const poses: Record<SpritePose, HTMLImageElement> = {
            idle,
            run,
            attack,
            skill,
            hit,
            knockdown,
          };

          // Pre-bake fast white hit-flash & colored afterimage silhouettes once at startup
          // (eliminates expensive runtime ctx.filter / ctx.shadowBlur frame drops!)
          const flashPoses = {} as Record<SpritePose, HTMLCanvasElement>;
          const ghostPoses = {} as Record<SpritePose, HTMLCanvasElement>;
          for (const p of ALL_POSES) {
            flashPoses[p] = this.bakeTintedSilhouette(poses[p], '#FFFFFF');
            ghostPoses[p] = this.bakeTintedSilhouette(poses[p], def.themeColor);
          }

          this.fighters.set(def.id, {
            portrait,
            ultimateSplash,
            poses,
            flashPoses,
            ghostPoses,
          });
        })()
      );
    }

    await Promise.all(tasks);
  }

  public getFighter(id: string): LoadedFighterImages | undefined {
    return this.fighters.get(id);
  }

  private bakeTintedSilhouette(img: HTMLImageElement, color: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || 1;
    c.height = img.naturalHeight || 1;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, c.width, c.height);
      }
    }
    return c;
  }

  private loadImg(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(img);
      img.src = url;
    });
  }
}
