/** Whether a finger or a button of the mouse is down now. */
let isDown = false;
const press = { capture: true };
window.addEventListener("pointerdown", () => (isDown = true), press);
for (const type of ["pointerup", "pointercancel"])
  window.addEventListener(type, () => (isDown = false), press);

/**
 * Do this once the press that goes on now is over, with its click. Something that moves what is
 * under the pointer in between would take the click away.
 */
export function afterPress(then: () => void) {
  if (!isDown) return void setTimeout(then);
  const over = () => {
    window.removeEventListener("pointerup", over);
    window.removeEventListener("pointercancel", over);
    setTimeout(then);
  };
  window.addEventListener("pointerup", over);
  window.addEventListener("pointercancel", over);
}
