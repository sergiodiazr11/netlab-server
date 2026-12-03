const http = require('http');
const { Server } = require('socket.io');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('NetLab-Control Relay Server v2.6 Activo');
});

const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e7
});

const rooms = {}; // { roomCode: { teacherId, labName, teacherName } }

io.on('connection', (socket) => {
  socket.on('create-room', ({ roomCode, labName, teacherName }) => {
    rooms[roomCode] = {
      teacherId: socket.id,
      labName: labName || roomCode,
      teacherName: teacherName || 'Docente'
    };
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.isTeacher = true;
  });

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

    socket.emit('join-success', {
      roomCode,
      labName: room.labName,
      teacherName: room.teacherName
    });
  });

  socket.on('screen-frame', (payload) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-screen', { id: socket.id, ...payload });
    }
  });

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

  socket.on('teacher-command', ({ targetId, command, payload }) => {
    io.to(targetId).emit('execute-command', { command, payload });
  });

  socket.on('raise-hand', ({ studentName, pcName }) => {
    const room = rooms[socket.roomCode];
    if (room) {
      io.to(room.teacherId).emit('student-raise-hand', { id: socket.id, studentName, pcName });
    }
  });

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
server.listen(PORT, () => console.log(`NetLab Relay Server v2.6 corriendo en puerto ${PORT}`));
