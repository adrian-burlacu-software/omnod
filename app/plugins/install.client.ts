// Listen for the browser's install offer from the start (it can fire before any screen mounts),
// and register the service worker as early as possible so it controls the page.
export default defineNuxtPlugin(() => {
  startInstallWatch()
  registerServiceWorker()
})
