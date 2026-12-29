<!doctype html>
<html>
  <head>
    <title>Dialog without Close and an unexplained invalid field</title>
  </head>
  <body>
    <div role="dialog" aria-label="Profile">
      <label for="email">Email</label>
      <input id="email" aria-invalid="true" aria-describedby="email-error">
      <span id="email-error">Email is required</span>
      <label for="name">Name</label>
      <input id="name" aria-invalid="true">
      <button id="submit">Submit</button>
    </div>
  </body>
</html>
