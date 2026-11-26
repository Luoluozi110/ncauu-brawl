import './ui/styles/theme.css';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { BattleSimulation } from './combat/BattleSimulation';
import { AssetLoader } from './render/AssetLoader';
import { BattleRenderer } from './render/BattleRenderer';
import { GameUI } from './ui/GameUI';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-layer') as HTMLElement;

  const assets = new AssetLoader();
  assets.loadAll();

  const input = new InputManager();
  const sim = new BattleSimulation(input, {
    mode: 'pve',
    p1FighterId: 'scholar_puppeteer', // 猪猪糖
    p2FighterId: 'balloon_brawler',   // 米老鼠
    p1Scroll: 'earth_slam',
    p2Scroll: 'super_armor',
    aiDifficulty: 'normal',
  });

  const renderer = new BattleRenderer(canvas, assets);
  renderer.bindEvents(sim);

  const ui = new GameUI(uiRoot, sim, renderer, input);

  const loop = new GameLoop(
    () => {
      const modalOpen =
        document.getElementById('lobby-modal')?.classList.contains('open') ||
        document.getElementById('finish-overlay')?.classList.contains('open');
      if (!modalOpen) {
        sim.tick();
        renderer.stepEffects(sim);
      }
      ui.update();
    },
    (alpha) => {
      renderer.render(sim, alpha);
    }
  );

  loop.start();

  // Ensure Vite HMR never leaves duplicate loops or input listeners alive
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      loop.stop();
      input.destroy();
    });
  }
}

bootstrap();
