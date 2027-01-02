// Dán vào https://script.google.com. Đặt Script property MAIL_SECRET trong Project Settings.
function doPost(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('MAIL_SECRET');
  const data = JSON.parse(e.postData.contents);
  if (!secret || data.secret !== secret) return ContentService.createTextOutput('forbidden');
  MailApp.sendEmail(data.to, data.subject, data.text);
  return ContentService.createTextOutput('ok');
}
