// Hands the captured area to the editor.
desktop.call('take-shot').then((image) => image && putShot(image)).then(() => location.replace('editor.html'));
