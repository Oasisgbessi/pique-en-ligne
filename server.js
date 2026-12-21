/* Serveur du Pique en ligne : node server.js puis ouvrir http://localhost:3000 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Hub } = require('./shared/table.js');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.get('/sante', (req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

const hub = new Hub({
  send: (sid, ev, data) => io.to(sid).emit(ev, data),
  broadcast: (ev, data) => io.emit(ev, data)
});

io.on('connection', socket => {
  for (const ev of ['hello', 'rename', 'join', 'leave', 'act', 'chat', 'voice-join', 'voice-leave', 'voice-signal']) {
    socket.on(ev, data => {
      try { hub.handle(socket.id, ev, data); } catch (e) { console.error(e); }
    });
  }
  socket.on('disconnect', () => hub.drop(socket.id));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Pique en ligne sur le port ' + PORT));
