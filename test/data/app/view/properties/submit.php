<!doctype html>
<html>
  <head>
    <title>Form rejected without a message</title>
  </head>
  <body>
    <form id="register">
      <label for="email">Email</label>
      <input id="email" name="email">
      <button type="submit">Register</button>
    </form>
    <script>
      document.getElementById('register').addEventListener('submit', function (e) {
        e.preventDefault();
        fetch('/properties/validate', { method: 'POST', body: new FormData(e.target) });
      });
    </script>
  </body>
</html>
