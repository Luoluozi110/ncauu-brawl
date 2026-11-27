import './ui/styles/theme.css';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { sound } from './core/SoundSynth';
import { BattleSimulation } from './combat/BattleSimulation';
import { OnlineClient } from './net/OnlineClient';
import { AssetLoader } from './render/AssetLoader';
import { BattleRenderer } from './render/BattleRenderer';
import { GameUI } from './ui/GameUI';

function setupResponsiveStage(): () => void {
  const app = document.getElementById('app') as HTMLElement;
  const stageFrame = document.getElementById('stage-frame') as HTMLElement;
  const uiStage = document.getElementById('ui-stage') as HTMLElement;

  const updateLayout = () => {
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const isPortrait = vh > vw;

    app.classList.toggle('is-portrait', isPortrait);

    const isTouch =
      navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
    const shortSide = Math.min(vw, vh);
    const longSide = Math.max(vw, vh);
    const isPhone = shortSide <= 540;
    const isTablet = !isPhone && isTouch && longSide <= 1400;

    app.classList.toggle('is-touch', isTouch);
    app.classList.toggle('is-phone', isPhone);
    app.classList.toggle('is-tablet', isTablet);

    // Compute exact 16:9 stage rectangle fitting inside current viewport
    const scale = Math.min(vw / 1280, vh / 720);
    const stageW = Math.floor(1280 * scale);
    const stageH = Math.floor(720 * scale);

    stageFrame.style.width = `${stageW}px`;
    stageFrame.style.height = `${stageH}px`;
    uiStage.style.transform = `scale(${scale})`;

    // Pure unitless ergonomic control scale for phones, tablets, and desktop
    let ctrlScale = 1;
    if (vh <= 540) {
      // Phone landscape (e.g., 375px -> 0.72, 390px -> 0.75, 430px -> 0.82)
      ctrlScale = Math.max(0.66, Math.min(0.84, vh / 520));
    } else if (vh <= 860 && vw <= 1400) {
      // Tablet / compact laptop (e.g., iPad 1024x768 -> 0.92)
      ctrlScale = Math.max(0.84, Math.min(0.98, vh / 830));
    }
    app.style.setProperty('--ctrl-scale', ctrlScale.toFixed(3));
  };

  updateLayout();
  window.addEventListener('resize', updateLayout);
  window.addEventListener('orientationchange', updateLayout);
  window.visualViewport?.addEventListener('resize', updateLayout);

  const unlockOnce = () => {
    sound.unlock();
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('touchstart', unlockOnce);
    window.removeEventListener('keydown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('touchstart', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce, { passive: true });

  return () => {
    window.removeEventListener('resize', updateLayout);
    window.removeEventListener('orientationchange', updateLayout);
    window.visualViewport?.removeEventListener('resize', updateLayout);
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('touchstart', unlockOnce);
    window.removeEventListener('keydown', unlockOnce);
  };
}

async function bootstrap(): Promise<void> {
  const cleanupLayout = setupResponsiveStage();

  const app = document.getElementById('app') as HTMLElement;
  const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  const uiStage = document.getElementById('ui-stage') as HTMLElement;
  const controlsRoot = document.getElementById('controls-root') as HTMLElement;
  const portraitGuard = document.getElementById('portrait-guard') as HTMLElement;

  const assets = new AssetLoader();
  assets.loadAll();

  const input = new InputManager();
  const sim = new BattleSimulation(input, {
    mode: 'pve',
    p1FighterId: 'auto_secretary',   // 书记
    p2FighterId: 'sago_shutter',     // 西米露
    p1Scroll: 'earth_slam',
    p2Scroll: 'super_armor',
    aiDifficulty: 'normal',
  });

  const renderer = new BattleRenderer(canvas, assets);
  renderer.bindEvents(sim);

  const online = new OnlineClient(sim, input);
  const ui = new GameUI(uiStage, controlsRoot, portraitGuard, sim, renderer, input, online);

  const loop = new GameLoop(
    () => {
      const portraitBlocked =
        app.classList.contains('is-portrait') &&
        portraitGuard.classList.contains('blocking');
      const lobbyOpen = Boolean(document.getElementById('lobby-modal')?.classList.contains('open'));
      const finishOpen = Boolean(
        document.getElementById('finish-overlay')?.classList.contains('open')
      );

      if (sim.mode === 'online' && online.isOnlineSessionDrivingBattle()) {
        if (!lobbyOpen) {
          const stepped = online.tickBattleFrame();
          if (stepped) {
            renderer.stepEffects(sim);
          }
        }
      } else {
        const modalOpen = lobbyOpen || finishOpen || portraitBlocked;
        if (!modalOpen) {
          sim.tick();
          renderer.stepEffects(sim);
        }
      }
      ui.update();
    },
    (alpha) => {
      renderer.render(sim, alpha);
    }
  );

  loop.start();

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      loop.stop();
      online.destroy();
      input.destroy();
      ui.destroy();
      cleanupLayout();
    });
  }
}

bootstrap();
