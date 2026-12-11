let switchIdCounter = 0;

export class HapticManager {
  /**
   * Triggers vibration on Android / supporting browsers once user activation exists.
   * Safe no-op on iOS Safari or prior to first tap/click.
   */
  public pulse(pattern: number | number[] = 12): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if ('userActivation' in navigator && !navigator.userActivation.hasBeenActive) {
        return;
      }
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore restricted vibration calls
      }
    }
  }

  /**
   * Enhances a primary UI button with an iOS 26.5+ compatible native <input type="checkbox" switch>
   * paired with a transparent <label> overlay so physical taps fire the iPhone Taptic Engine,
   * while forwarding activation cleanly to onActivate on both iOS, Android, and desktop.
   */
  public bindPrimaryButton(
    button: HTMLButtonElement,
    onActivate: (event: Event) => void,
    options?: { requireTrustedGesture?: boolean },
  ): () => void {
    // When synchronous trusted activation is required (e.g., Act 0 AudioContext & Sensor unlock),
    // bind directly to touchend + click without label redirection (which sets isTrusted=false on iOS).
    if (options?.requireTrustedGesture) {
      let triggeredRecently = false;
      const handler = (event: Event): void => {
        if (button.disabled || triggeredRecently) {
          return;
        }
        triggeredRecently = true;
        window.setTimeout(() => {
          triggeredRecently = false;
        }, 320);
        this.pulse(16);
        onActivate(event);
      };
      button.addEventListener('touchend', handler);
      button.addEventListener('click', handler);
      return () => {
        button.removeEventListener('touchend', handler);
        button.removeEventListener('click', handler);
      };
    }

    switchIdCounter += 1;
    const switchId = `agy-haptic-sw-${switchIdCounter}`;

    button.classList.add('haptic-switch-host');

    const hiddenSwitch = document.createElement('input');
    hiddenSwitch.type = 'checkbox';
    hiddenSwitch.setAttribute('switch', '');
    hiddenSwitch.id = switchId;
    hiddenSwitch.className = 'haptic-hidden-switch';
    hiddenSwitch.tabIndex = -1;
    hiddenSwitch.setAttribute('aria-hidden', 'true');

    const labelOverlay = document.createElement('label');
    labelOverlay.htmlFor = switchId;
    labelOverlay.className = 'haptic-label-overlay';
    labelOverlay.setAttribute('aria-hidden', 'true');

    let handledViaSwitch = false;

    const onSwitchChange = (event: Event): void => {
      if (button.disabled) {
        return;
      }
      handledViaSwitch = true;
      window.setTimeout(() => {
        handledViaSwitch = false;
      }, 150);
      this.pulse(14);
      onActivate(event);
    };

    const onDirectClick = (event: MouseEvent): void => {
      if (button.disabled || handledViaSwitch) {
        return;
      }
      if (event.target === hiddenSwitch || event.target === labelOverlay) {
        return;
      }
      this.pulse(14);
      onActivate(event);
    };

    hiddenSwitch.addEventListener('change', onSwitchChange);
    button.addEventListener('click', onDirectClick);

    button.appendChild(hiddenSwitch);
    button.appendChild(labelOverlay);

    return () => {
      hiddenSwitch.removeEventListener('change', onSwitchChange);
      button.removeEventListener('click', onDirectClick);
      hiddenSwitch.remove();
      labelOverlay.remove();
    };
  }
}
