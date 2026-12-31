import { Injectable, signal } from '@angular/core';

function readPrivacyFlag(): boolean {
  try {
    return sessionStorage.getItem('ines_privacy_mode') === 'true';
  } catch {
    return false;
  }
}

@Injectable({ providedIn: 'root' })
export class PrivacyService {
  readonly enabled = signal(readPrivacyFlag());

  toggle() {
    this.enabled.update((v) => !v);
    try {
      sessionStorage.setItem('ines_privacy_mode', String(this.enabled()));
    } catch {
      /* best effort */
    }
  }
}
