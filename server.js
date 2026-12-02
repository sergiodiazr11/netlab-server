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
    console.log(`Sala creada: ${roomCode}`);
  });

  socket.on('join-room', ({ roomCode, studentName, pcName }) => {
    const teacherId = rooms[roomCode];
    if (!teacherId) {
      socket.emit('join-error', 'Código de sala inválido o el docente aún no inicia.');
      return;
    }
    socket.join(roomCode);
    socket.roomCode = roomCode;

    io.to(teacherId).emit('student-joined', {
      id: socket.id,
      studentName,
      pcName
    });
    socket.emit('join-success', roomCode);
  });

  socket.on('screen-frame', (base64Img) => {
    const teacherId = rooms[socket.roomCode];
    if (teacherId) {
      io.to(teacherId).emit('student-screen', { id: socket.id, image: base64Img });
    }
  });

  socket.on('webcam-frame', (base64Cam) => {
    const teacherId = rooms[socket.roomCode];
    if (teacherId) {
      io.to(teacherId).emit('student-webcam', { id: socket.id, image: base64Cam });
    }
  });

  socket.on('teacher-command', ({ targetId, command, payload }) => {
    io.to(targetId).emit('execute-command', { command, payload });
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