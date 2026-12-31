import nodemailer, { type Transporter } from 'nodemailer';
import type {
  ListingKind,
  NotificationCategory,
  NotificationItem,
} from '../../../shared/types.ts';
import { env } from '../config/env.ts';
import { query } from '../db/pool.ts';

export function mapNotificationRow(row: Record<string, unknown>): NotificationItem {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    category: String(row.category) as NotificationCategory,
    title: String(row.title),
    message: String(row.message),
    listingKind: row.listing_kind ? (String(row.listing_kind) as ListingKind) : null,
    listingId: row.listing_id ? String(row.listing_id) : null,
    inquiryId: row.inquiry_id ? String(row.inquiry_id) : null,
    readAt: row.read_at
      ? row.read_at instanceof Date
        ? row.read_at.toISOString()
        : String(row.read_at)
      : null,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

let cachedTransporter: Transporter | null = null;

function getSmtpTransporter(): Transporter | null {
  if (!env.smtpHost) return null;
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: env.smtpUser && env.smtpPass ? { user: env.smtpUser, pass: env.smtpPass } : undefined,
    });
  }
  return cachedTransporter;
}

async function sendEmailNotification(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<boolean> {
  try {
    if (env.emailProvider === 'resend' && env.resendApiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.emailFrom,
          to: [params.to],
          subject: params.subject,
          text: params.text,
        }),
      });
      if (!res.ok) {
        console.warn(`[DirectEstate Notify][Resend] HTTP ${res.status} sending to ${params.to}`);
        return false;
      }
      return true;
    }

    if (env.emailProvider === 'smtp' && env.smtpHost) {
      const tx = getSmtpTransporter();
      if (!tx) return false;
      await tx.sendMail({
        from: env.emailFrom,
        to: params.to,
        subject: params.subject,
        text: params.text,
      });
      return true;
    }
  } catch (err) {
    console.warn(
      '[DirectEstate Notify][Email] Delivery failed:',
      err instanceof Error ? err.message : err,
    );
  }
  return false;
}

async function sendSmsNotification(params: { to: string; body: string }): Promise<boolean> {
  if (
    env.smsProvider !== 'twilio' ||
    !env.twilioAccountSid ||
    !env.twilioAuthToken ||
    !env.twilioFrom
  ) {
    return false;
  }
  try {
    const auth = Buffer.from(`${env.twilioAccountSid}:${env.twilioAuthToken}`).toString('base64');
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.twilioAccountSid)}/Messages.json`;
    const form = new URLSearchParams({
      To: params.to,
      From: env.twilioFrom,
      Body: params.body.slice(0, 1500),
    });
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (!res.ok) {
      console.warn(`[DirectEstate Notify][Twilio] HTTP ${res.status} sending SMS`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(
      '[DirectEstate Notify][SMS] Delivery failed:',
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

export async function createNotification(params: {
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  listingKind?: ListingKind | null;
  listingId?: string | null;
  inquiryId?: string | null;
}): Promise<NotificationItem | null> {
  try {
    const inserted = await query(
      `INSERT INTO notifications (
         user_id, category, title, message, listing_kind, listing_id, inquiry_id
       ) VALUES ($1, $2, $3, $4, $5::listing_kind, $6, $7)
       RETURNING *`,
      [
        params.userId,
        params.category,
        params.title.slice(0, 200),
        params.message.slice(0, 1000),
        params.listingKind ?? null,
        params.listingId ?? null,
        params.inquiryId ?? null,
      ],
    );
    const item = mapNotificationRow(inserted.rows[0]);

    if (env.nodeEnv !== 'test') {
      const userRes = await query<{ email: string | null; phone: string | null }>(
        `SELECT email, phone FROM users WHERE id = $1`,
        [params.userId],
      );
      const recipient = userRes.rows[0];

      const emailConfigured =
        (env.emailProvider === 'resend' && Boolean(env.resendApiKey)) ||
        (env.emailProvider === 'smtp' && Boolean(env.smtpHost));
      if (emailConfigured && recipient?.email) {
        void sendEmailNotification({
          to: recipient.email,
          subject: `DirectEstate: ${params.title}`,
          text: `${params.title}\n\n${params.message}\n\nOpen DirectEstate: ${env.appBaseUrl}`,
        });
      } else if (env.nodeEnv !== 'production') {
        console.log(
          `[DirectEstate Notify][EmailFallback] user=${params.userId} [${params.category}] ${params.title}: ${params.message}`,
        );
      }

      const smsConfigured =
        env.smsProvider === 'twilio' &&
        Boolean(env.twilioAccountSid && env.twilioAuthToken && env.twilioFrom);
      if (smsConfigured && recipient?.phone) {
        void sendSmsNotification({
          to: recipient.phone,
          body: `DirectEstate: ${params.title} — ${params.message}`,
        });
      } else if (env.nodeEnv !== 'production') {
        console.log(
          `[DirectEstate Notify][SmsFallback] user=${params.userId} [${params.category}] ${params.title}`,
        );
      }
    }

    return item;
  } catch (err) {
    console.warn(
      '[DirectEstate Notify] Failed to persist notification:',
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
