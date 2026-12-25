// Hands a captured image from the popup to the editor.
// IndexedDB is used because session storage is limited to 10 MB.
function shotStore(work) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('driveshot', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('shots');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction('shots', 'readwrite');
      const request = work(tx.objectStore('shots'));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

const putShot = (image) => shotStore((s) => s.put(image, 'latest'));

// Reads the image once and removes it, so no copy stays on disk.
const takeShot = () => shotStore((s) => {
  const request = s.get('latest');
  s.delete('latest');
  return request;
});
