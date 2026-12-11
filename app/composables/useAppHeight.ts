// Keeping the prompt right above the keyboard.
//
// Normally the browser shrinks the page above the keyboard (interactive-widget=resizes-content) and
// the shell uses the visible height from visualViewport. In full screen, Chrome-family browsers on
// Android shrink the page by the keyboard plus the (hidden) navigation bar, leaving a gap in the app's
// colour. There, where the VirtualKeyboard API exists, Omnod lays the keyboard over the page itself
// and lifts the shell by the keyboard's exact height (--kb-h).
let started = false

interface VirtualKeyboard extends EventTarget { overlaysContent: boolean, boundingRect: DOMRect }

export function useAppHeight() {
  if (started || typeof window === 'undefined') return
  started = true
  const root = document.documentElement.style
  const vv = window.visualViewport
  const vk = (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard

  const setHeight = () => { if (vv) root.setProperty('--app-h', `${Math.round(vv.height)}px`) }
  const setKeyboard = () => {
    const h = vk && vk.overlaysContent ? Math.round(vk.boundingRect.height) : 0
    root.setProperty('--kb-h', `${h}px`)
    setHeight()
  }
  const onFullscreen = () => {
    if (vk) vk.overlaysContent = !!document.fullscreenElement
    requestAnimationFrame(setKeyboard)
  }

  vv?.addEventListener('resize', setHeight)
  vk?.addEventListener('geometrychange', setKeyboard)
  document.addEventListener('fullscreenchange', onFullscreen)
  onFullscreen()
}
