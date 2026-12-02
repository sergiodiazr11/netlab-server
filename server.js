const http = require('http');
const { Server } = require('socket.io');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('NetLab-Control Relay Server Activo');
});

const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e7
});

const rooms = {};

io.on('connection', (socket) => {
  socket.on('create-room', (roomCode) => {
    rooms[roomCode] = socket.id;
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.isTeacher = true;
  });

  socket.on('join-room', ({ roomCode, studentName, pcName, sysInfo }) => {
    const teacherId = rooms[roomCode];
    if (!teacherId) {
      socket.emit('join-error', 'Código de sala inválido o el docente aún no inicia.');
      return;
    }
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.studentName = studentName;

    io.to(teacherId).emit('student-joined', {
      id: socket.id,
      studentName,
      pcName,
      sysInfo
    });
    socket.emit('join-success', roomCode);
  });

  // Pantalla + Telemetría completa (CPU, RAM, Disco, Apps abiertas)
  socket.on('screen-frame', (payload) => {
    const teacherId = rooms[socket.roomCode];
    if (teacherId) {
      io.to(teacherId).emit('student-screen', { id: socket.id, ...payload });
    }
  });

  socket.on('webcam-frame', (base64Cam) => {
    const teacherId = rooms[socket.roomCode];
    if (teacherId) {
      io.to(teacherId).emit('student-webcam', { id: socket.id, image: base64Cam });
    }
  });

  // Comandos del Docente -> Estudiante
  socket.on('teacher-command', ({ targetId, command, payload }) => {
    io.to(targetId).emit('execute-command', { command, payload });
  });

  // CHAT GENERAL (Toda la sala)
  socket.on('chat-general', ({ sender, role, text }) => {
    if (socket.roomCode) {
      io.to(socket.roomCode).emit('chat-general-msg', {
        sender,
        role,
        text,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });
    }
  });

  // CHAT PRIVADO (Docente <-> Estudiante específico)
  socket.on('chat-private', ({ targetId, sender, role, text }) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const teacherId = rooms[socket.roomCode];

    if (role === 'teacher' && targetId) {
      io.to(targetId).emit('chat-private-msg', { peerId: teacherId, sender, role, text, time });
      socket.emit('chat-private-msg', { peerId: targetId, sender, role, text, time });
    } else if (role === 'student' && teacherId) {
      io.to(teacherId).emit('chat-private-msg', { peerId: socket.id, sender, role, text, time });
      socket.emit('chat-private-msg', { peerId: teacherId, sender, role, text, time });
    }
  });

  // Estudiante pide ayuda al docente
  socket.on('raise-hand', ({ studentName, pcName }) => {
    const teacherId = rooms[socket.roomCode];
    if (teacherId) {
      io.to(teacherId).emit('student-raise-hand', { id: socket.id, studentName, pcName });
    }
  });
  
  socket.on('disconnect', () => {
    if (socket.isTeacher && socket.roomCode) {
      io.to(socket.roomCode).emit('room-closed');
      delete rooms[socket.roomCode];
    } else if (socket.roomCode && rooms[socket.roomCode]) {
      io.to(rooms[socket.roomCode]).emit('student-left', socket.id);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor Puente corriendo en puerto ${PORT}`));
