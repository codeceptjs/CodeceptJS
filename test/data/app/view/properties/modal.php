<!doctype html>
<html>
  <head>
    <title>Modal ignoring Escape</title>
  </head>
  <body>
    <button id="open" onclick="document.getElementById('settings').hidden = false">Open settings</button>
    <div id="settings" role="dialog" aria-modal="true" aria-label="Settings" hidden>
      <h2>Settings</h2>
      <button onclick="document.getElementById('settings').hidden = true">Close</button>
    </div>
  </body>
</html>
