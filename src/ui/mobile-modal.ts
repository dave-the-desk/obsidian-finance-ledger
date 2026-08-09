const NON_KEYBOARD_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

export function installMobileModalBehavior(
  modalEl: HTMLElement,
  contentEl: HTMLElement,
): () => void {
  modalEl.classList.add("finance-ledger-modal");
  contentEl.classList.add("finance-ledger-scrollable-content");
  const dismissKeyboard = document.createElement("button");
  dismissKeyboard.type = "button";
  dismissKeyboard.className = "finance-ledger-keyboard-dismiss";
  dismissKeyboard.textContent = "Done";
  dismissKeyboard.setAttribute("aria-label", "Dismiss keyboard");
  modalEl.append(dismissKeyboard);
  const viewport = window.visualViewport;
  let baselineHeight = viewport?.height ?? window.innerHeight;
  let baselineWidth = viewport?.width ?? window.innerWidth;
  let keyboardOpen = false;
  const updateViewport = (): void => {
    const height = viewport?.height ?? window.innerHeight;
    const width = viewport?.width ?? window.innerWidth;
    if (Math.abs(width - baselineWidth) > 40) {
      baselineWidth = width;
      baselineHeight = height;
    } else {
      baselineHeight = Math.max(baselineHeight, height);
    }
    const keyboardThreshold = Math.max(120, baselineHeight * 0.2);
    keyboardOpen =
      viewport !== undefined &&
      hasKeyboardFocus(contentEl) &&
      baselineHeight - height >= keyboardThreshold;
    modalEl.classList.toggle("finance-ledger-keyboard-open", keyboardOpen);
    modalEl.style.setProperty(
      "--finance-ledger-visible-height",
      `${Math.max(240, height - 16).toString()}px`,
    );
    modalEl.style.setProperty(
      "--finance-ledger-keyboard-fallback",
      `${Math.min(360, Math.max(240, baselineHeight * 0.4)).toString()}px`,
    );
  };
  const clampKeyboardScroll = (): void => {
    if (!keyboardOpen) return;
    const maximum = Math.max(
      0,
      contentEl.scrollHeight - contentEl.clientHeight,
    );
    if (contentEl.scrollTop < 0) contentEl.scrollTop = 0;
    else if (contentEl.scrollTop > maximum) contentEl.scrollTop = maximum;
  };
  const revealFocusedField = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    modalEl.classList.toggle(
      "finance-ledger-keyboard-focus",
      isKeyboardControl(target),
    );
    updateViewport();
    window.setTimeout(() => {
      target.scrollIntoView({ block: "center", inline: "nearest" });
    }, 120);
  };
  const updateAfterFocusChange = (): void => {
    window.setTimeout(() => {
      modalEl.classList.toggle(
        "finance-ledger-keyboard-focus",
        hasKeyboardFocus(contentEl),
      );
      updateViewport();
    }, 0);
  };
  const hideKeyboard = (event?: Event): void => {
    event?.preventDefault();
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    modalEl.classList.remove(
      "finance-ledger-keyboard-focus",
      "finance-ledger-keyboard-open",
    );
  };
  updateViewport();
  viewport?.addEventListener("resize", updateViewport);
  viewport?.addEventListener("scroll", updateViewport);
  contentEl.addEventListener("focusin", revealFocusedField);
  contentEl.addEventListener("focusout", updateAfterFocusChange);
  contentEl.addEventListener("scroll", clampKeyboardScroll);
  dismissKeyboard.addEventListener("pointerdown", hideKeyboard);
  dismissKeyboard.addEventListener("click", hideKeyboard);
  return () => {
    viewport?.removeEventListener("resize", updateViewport);
    viewport?.removeEventListener("scroll", updateViewport);
    contentEl.removeEventListener("focusin", revealFocusedField);
    contentEl.removeEventListener("focusout", updateAfterFocusChange);
    contentEl.removeEventListener("scroll", clampKeyboardScroll);
    dismissKeyboard.removeEventListener("pointerdown", hideKeyboard);
    dismissKeyboard.removeEventListener("click", hideKeyboard);
    dismissKeyboard.remove();
    modalEl.classList.remove(
      "finance-ledger-keyboard-focus",
      "finance-ledger-keyboard-open",
    );
  };
}

function hasKeyboardFocus(contentEl: HTMLElement): boolean {
  const active = document.activeElement;
  if (active === null || !contentEl.contains(active)) return false;
  return active instanceof HTMLElement && isKeyboardControl(active);
}

function isKeyboardControl(element: HTMLElement): boolean {
  if (element instanceof HTMLTextAreaElement || element.isContentEditable)
    return true;
  if (!(element instanceof HTMLInputElement)) return false;
  return (
    !NON_KEYBOARD_INPUT_TYPES.has(element.type.toLocaleLowerCase("en-US")) &&
    !element.readOnly &&
    !element.disabled
  );
}
