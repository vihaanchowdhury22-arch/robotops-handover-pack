'use strict';

/* Optional email notification for new demo requests.
   Sends through Resend only when RESEND_API_KEY, LEAD_NOTIFY_TO and LEAD_NOTIFY_FROM are set.
   Never throws: the lead is already stored even if email fails. */

function emailConfigured() {
  return !!(process.env.RESEND_API_KEY && process.env.LEAD_NOTIFY_TO && process.env.LEAD_NOTIFY_FROM);
}

function summaryText(lead) {
  const attribution = lead.attribution || {};
  return [
    'New demonstration request from caranthir',
    '',
    'Reference: ' + lead.reference,
    'Received: ' + lead.receivedAt,
    '',
    'Name: ' + lead.name,
    'Work email: ' + lead.email + ' (' + lead.emailType + ')',
    'Company: ' + lead.company,
    'Job title: ' + lead.jobTitle,
    'Website: ' + (lead.website || 'not given'),
    'Robotics deployments: ' + lead.deployments,
    'Robotics systems: ' + (lead.robotTypes || []).join(', '),
    '',
    'Main commissioning challenge:',
    lead.challenge,
    '',
    'Source: ' + (attribution.channel || 'direct') +
      (attribution.source ? ' / ' + attribution.source : '') +
      (attribution.medium ? ' / ' + attribution.medium : '') +
      (attribution.campaign ? ' / ' + attribution.campaign : ''),
    'Page: ' + (lead.page || '/'),
    '',
    'View and manage this lead in the admin inbox.'
  ].join('\n');
}

async function sendLeadNotification(lead) {
  if (!emailConfigured()) return 'skipped';
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.LEAD_NOTIFY_FROM,
        to: [process.env.LEAD_NOTIFY_TO],
        subject: 'New demo request: ' + lead.company + ' (' + lead.reference + ')',
        text: summaryText(lead)
      }),
      signal: AbortSignal.timeout(6000)
    });
    return response.ok ? 'sent' : 'failed';
  } catch (error) {
    return 'failed';
  }
}

module.exports = { sendLeadNotification: sendLeadNotification, emailConfigured: emailConfigured };
