// Cast Web Receiver. The sender sends the room code and the private TV key on
// a custom channel; we then display the existing TV page in a full-screen
// frame so the game logic stays in one place.
const JOIN_NAMESPACE = 'urn:x-cast:com.guesssong.game';

const messageBox = document.getElementById('receiver-message');
const messageCopy = document.getElementById('receiver-copy');
const frame = document.getElementById('receiver-frame');

function showMessage(text) {
  messageCopy.textContent = text;
  messageBox.style.display = 'flex';
  frame.style.display = 'none';
  frame.removeAttribute('src');
}

function showGame(code, hostKey) {
  messageBox.style.display = 'none';
  frame.style.display = 'block';
  frame.src = `${window.location.origin}/tv/${code}?cast=1#hostKey=${encodeURIComponent(hostKey)}`;
}

const isCastDevice = /CrKey/.test(navigator.userAgent);

if (!window.cast?.framework?.CastReceiverContext || !isCastDevice) {
  showMessage('This page is the TV receiver. Connect from the host controller to show the game on a Chromecast.');
} else {
  const context = window.cast.framework.CastReceiverContext.getInstance();

  context.addCustomMessageListener(JOIN_NAMESPACE, (event) => {
    const data = event?.data;
    if (!data || data.type !== 'JOIN') return;

    const code = typeof data.code === 'string' ? data.code.toUpperCase() : '';
    const hostKey = typeof data.hostKey === 'string' ? data.hostKey : '';
    if (!/^[A-Z2-9]{6}$/.test(code) || !/^[A-Za-z0-9_-]{10,200}$/.test(hostKey)) {
      showMessage('The host sent invalid TV session details. Reconnect from the host controller.');
      return;
    }
    showGame(code, hostKey);
  });

  context.start({ statusText: 'Guess Song Game' });
}
