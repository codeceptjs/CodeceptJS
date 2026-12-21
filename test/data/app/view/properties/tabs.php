<!doctype html>
<html>
  <head>
    <title>Tabs selecting two tabs</title>
  </head>
  <body>
    <div role="tablist" aria-label="Sections">
      <button role="tab" aria-selected="true">General</button>
      <button role="tab" aria-selected="false">Advanced</button>
    </div>
    <script>
      document.querySelectorAll('[role="tab"]').forEach(function (tab) {
        tab.addEventListener('click', function () {
          tab.setAttribute('aria-selected', 'true');
        });
      });
    </script>
  </body>
</html>
