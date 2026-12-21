<!doctype html>
<html>
  <head>
    <title>Save request failing</title>
  </head>
  <body>
    <h1>Project</h1>
    <button id="save">Save</button>
    <script>
      document.getElementById('save').addEventListener('click', function () {
        setTimeout(function () {
          fetch('/properties/save', { method: 'POST', body: JSON.stringify({ name: 'Acme' }) });
        }, 300);
      });
    </script>
  </body>
</html>
