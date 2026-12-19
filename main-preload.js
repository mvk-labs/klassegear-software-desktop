const { contextBridge, ipcRenderer } = require('electron');

if (window.location && window.location.origin === 'https://keyboard.klassegear.software') {
  contextBridge.exposeInMainWorld('klassegearProfileStore', {
    loadSync: () => ipcRenderer.sendSync('profile-names:load'),
    save: (data) => ipcRenderer.send('profile-names:save', data),
  });
}
