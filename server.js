const http = require('http');
const { Server } = require('socket.io');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('NetLab-Control Relay Server v2.5 Activo');
});

const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e7
});

const rooms = {}; // { roomCode: { teacherId, labName } }

io.on('connection', (socket) => {
  // Docente crea o activa una sala
  socket.on('create-room', ({ roomCode, labName }) => {
    const code = typeof roomCode === 'string' ? roomCode : roomCode.roomCode;
    const name = typeof roomCode === 'object' && roomCode.labName ? roomCode.labName : (labName || code);
    rooms[code] = { teacherId: socket.id, labName: name };
    socket.join(code);
    socket.roomCode = code;
    socket.isTeacher = true;
  });

  // Estudiante se une a una sala
  socket.on('join-room', ({ roomCode, studentName, pcName, sysInfo }) => {
    const room = rooms[roomCode];
    if (!room) {
      socket.emit('join-error', 'Código de sala inválido o el docente aún no inicia.');
      return;
    }
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.studentName = studentName;

    io.to(room.teacherId).emit('student-joined', {
      id: socket.id,
      studentName,
      pcName,
      sysInfo,
      joinedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    });

    socket.emit('join-success', { roomCode, labName: room.labName });
  });

  // Pantalla + Telemetría del Estudiante -> Docente
  socket.on('screen-frame', (payload) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-screen', { id: socket.id, ...payload });
    }
  });

  // Proyector: Pantalla del Docente + Pizarra -> Todos los Estudiantes
  socket.on('teacher-broadcast-frame', (payload) => {
    if (socket.isTeacher && socket.roomCode) {
      socket.to(socket.roomCode).emit('teacher-screen-stream', payload);
    }
  });

  socket.on('teacher-broadcast-stop', () => {
    if (socket.isTeacher && socket.roomCode) {
      socket.to(socket.roomCode).emit('teacher-screen-stopped');
    }
  });

  // Privacidad: Solicitud y respuesta de Cámara Web
  socket.on('request-webcam', ({ targetId }) => {
    io.to(targetId).emit('webcam-permission-request');
  });

  socket.on('webcam-permission-response', ({ accepted }) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-webcam-response', {
        id: socket.id,
        studentName: socket.studentName,
        accepted
      });
    }
  });

  socket.on('webcam-frame', (base64Cam) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-webcam', { id: socket.id, image: base64Cam });
    }
  });

  // Canal de Voz del Aula (Audio en tiempo real con soberanía individual)
  socket.on('voice-chunk', ({ sender, role, audio }) => {
    if (socket.roomCode) {
      socket.to(socket.roomCode).emit('voice-stream', {
        id: socket.id,
        sender,
        role,
        audio
      });
    }
  });

  socket.on('voice-state-changed', ({ isSpeaking }) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-mic-status', { id: socket.id, isSpeaking });
    }
  });

  // Comandos del Docente -> Estudiante
  socket.on('teacher-command', ({ targetId, command, payload }) => {
    io.to(targetId).emit('execute-command', { command, payload });
  });

  // Estudiante solicita ayuda
  socket.on('raise-hand', ({ studentName, pcName }) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-raise-hand', { id: socket.id, studentName, pcName });
    }
  });

  // Chat General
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

  // Chat Privado 1 a 1
  socket.on('chat-private', ({ targetId, sender, role, text }) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const room = rooms[socket.roomCode];
    if (!room) return;

    if (role === 'teacher' && targetId) {
      io.to(targetId).emit('chat-private-msg', { peerId: room.teacherId, sender, role, text, time });
      socket.emit('chat-private-msg', { peerId: targetId, sender, role, text, time });
    } else if (role === 'student') {
      io.to(room.teacherId).emit('chat-private-msg', { peerId: socket.id, sender, role, text, time });
      socket.emit('chat-private-msg', { peerId: room.teacherId, sender, role, text, time });
    }
  });

  socket.on('disconnect', () => {
    if (socket.isTeacher && socket.roomCode) {
      io.to(socket.roomCode).emit('room-closed');
      delete rooms[socket.roomCode];
    } else if (socket.roomCode && rooms[socket.roomCode]) {
      io.to(rooms[socket.roomCode].teacherId).emit('student-left', socket.id);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`NetLab Relay Server v2.5 corriendo en puerto ${PORT}`));
