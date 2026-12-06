const messageElement = document.getElementById("message");

const messages = [
    "peak games boiiii",
    "yooooooo",
];

messageElement.textContent = messages[Math.floor(Math.random() * messages.length)];
