export class ViewportLock {
  private lastTouchEndMs = 0;
  private resizeTimer: number | null = null;
  private installed = false;

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    const now = performance.now();
    const delta = now - this.lastTouchEndMs;
    this.lastTouchEndMs = now;

    if (delta > 0 && delta < 300) {
      const target = event.target;
      const isInteractiveControl =
        target instanceof HTMLElement &&
        Boolean(target.closest('button, label, a, [data-allow-rapid-tap="true"]'));
      if (!isInteractiveControl && event.cancelable) {
        event.preventDefault();
      }
    }
  };

  private readonly handleGestureStart = (event: Event): void => {
    if (event.cancelable) {
      event.preventDefault();
    }
  };

  private readonly handleViewportResize = (): void => {
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
    }
    this.resizeTimer = window.setTimeout(() => {
      this.syncViewportHeight();
      this.resizeTimer = null;
    }, 80);
  };

  public install(): void {
    if (this.installed || typeof window === 'undefined') {
      return;
    }
    this.installed = true;

    const html = document.documentElement;
    html.style.overscrollBehaviorY = 'none';
    html.style.overflow = 'hidden';
    html.style.height = '100%';

    this.syncViewportHeight();

    document.addEventListener('touchend', this.handleTouchEnd, { passive: false });
    document.addEventListener('gesturestart', this.handleGestureStart, { passive: false });
    window.addEventListener('resize', this.handleViewportResize, { passive: true });
    window.visualViewport?.addEventListener('resize', this.handleViewportResize, { passive: true });
  }

  public uninstall(): void {
    if (!this.installed || typeof window === 'undefined') {
      return;
    }
    this.installed = false;
    document.removeEventListener('touchend', this.handleTouchEnd);
    document.removeEventListener('gesturestart', this.handleGestureStart);
    window.removeEventListener('resize', this.handleViewportResize);
    window.visualViewport?.removeEventListener('resize', this.handleViewportResize);
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
  }

  private syncViewportHeight(): void {
    const h = window.visualViewport?.height ?? window.innerHeight;
    if (h > 0) {
      document.documentElement.style.setProperty('--app-height', `${Math.round(h)}px`);
    }
  }
}
