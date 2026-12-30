export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  secondaryLabel?: string;
}

export type ConfirmResult = 'confirm' | 'secondary' | 'cancel';

/**
 * Displays a Shadow DOM confirmation dialog (immune to host page window.confirm overrides).
 */
export function showConfirmModal(
  container: HTMLElement,
  options: ConfirmOptions,
): Promise<ConfirmResult> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'le-modal-backdrop';

    const card = document.createElement('div');
    card.className = 'le-modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const titleEl = document.createElement('div');
    titleEl.className = 'le-modal-title';
    titleEl.textContent = options.title;

    const msgEl = document.createElement('div');
    msgEl.className = 'le-modal-msg';
    msgEl.textContent = options.message;

    const actions = document.createElement('div');
    actions.className = 'le-modal-actions';

    const close = (result: ConfirmResult) => {
      backdrop.remove();
      resolve(result);
    };

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'le-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.onclick = () => close('cancel');
    actions.appendChild(cancelBtn);

    if (options.secondaryLabel) {
      const secBtn = document.createElement('button');
      secBtn.type = 'button';
      secBtn.className = 'le-btn';
      secBtn.textContent = options.secondaryLabel;
      secBtn.onclick = () => close('secondary');
      actions.appendChild(secBtn);
    }

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = options.danger ? 'le-btn le-btn-danger' : 'le-btn le-btn-primary';
    okBtn.textContent = options.confirmLabel;
    okBtn.onclick = () => close('confirm');
    actions.appendChild(okBtn);

    backdrop.onclick = (e) => {
      if (e.target === backdrop) close('cancel');
    };

    card.append(titleEl, msgEl, actions);
    backdrop.appendChild(card);
    container.appendChild(backdrop);
    okBtn.focus();
  });
}
