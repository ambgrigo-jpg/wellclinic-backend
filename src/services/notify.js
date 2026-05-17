import { Resend } from 'resend';

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendEmail(appt) {
  if (!resend || !process.env.CLINIC_EMAIL) return { skipped: true };
  try {
    const html = `
      <h2>🦷 Новая запись с сайта</h2>
      <p><b>Имя:</b> ${escapeHtml(appt.name)}</p>
      <p><b>Телефон:</b> ${escapeHtml(appt.phone)}</p>
      ${appt.doctor ? `<p><b>Врач:</b> ${escapeHtml(appt.doctor)}</p>` : ''}
      ${appt.service ? `<p><b>Услуга:</b> ${escapeHtml(appt.service)}</p>` : ''}
      <p><b>Дата:</b> ${escapeHtml(appt.appointment_date)} в ${escapeHtml(appt.appointment_time)}</p>
    `;
    await resend.emails.send({
      from: process.env.EMAIL_FROM || 'noreply@stomwellclinic.ru',
      to: process.env.CLINIC_EMAIL,
      subject: `Новая запись: ${appt.name}`,
      html,
    });
    return { ok: true };
  } catch (e) {
    console.error('email error', e);
    return { ok: false };
  }
}
