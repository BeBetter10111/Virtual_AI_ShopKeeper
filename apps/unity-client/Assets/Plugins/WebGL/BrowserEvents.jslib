mergeInto(LibraryManager.library, {
  NotifyBrowser: function (eventName, payload) {
    if (typeof window.onUnityEvent === "function") {
      window.onUnityEvent(UTF8ToString(eventName), UTF8ToString(payload));
    }
  },
});
