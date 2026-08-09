export function captureReceiptFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.hidden = true;
    document.body.append(input);

    let settled = false;
    const finish = (file: File | null): void => {
      if (settled) return;
      settled = true;
      input.value = "";
      input.remove();
      resolve(file);
    };
    input.addEventListener(
      "change",
      () => finish(input.files?.item(0) ?? null),
      { once: true },
    );
    input.addEventListener("cancel", () => finish(null), { once: true });
    input.click();
  });
}
