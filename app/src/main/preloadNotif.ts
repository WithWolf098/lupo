// Fenêtre de notification : un seul message possible vers le processus principal (clic ou fermeture).
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('lupoNotif', {
  action: (a: 'clic' | 'fermer') => ipcRenderer.send('notif:action', a),
});
