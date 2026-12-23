import { Briefcase, Globe, MessageCircle } from 'lucide-react';
import {
  buildActivationWhatsAppLink,
  type WhatsAppChannel,
} from '../lib/appAuth';

interface WhatsAppChannelButtonsProps {
  phone: string;
  message: string;
  channels: WhatsAppChannel[];
  compact?: boolean;
  fullWidth?: boolean;
}

export function WhatsAppChannelButtons({
  phone,
  message,
  channels,
  compact = false,
  fullWidth = false,
}: WhatsAppChannelButtonsProps) {
  const enabledChannels = channels.filter((c) => c.enabled);
  if (enabledChannels.length === 0) return null;

  return (
    <div
      className={
        fullWidth
          ? 'grid grid-cols-1 sm:grid-cols-2 gap-2'
          : 'flex flex-wrap items-center gap-2'
      }
    >
      {enabledChannels.map((channel) => {
        const link = buildActivationWhatsAppLink(phone, message, channel);
        if (!link) return null;

        const isBusiness = channel.kind === 'whatsapp_business';
        const isWeb = channel.kind === 'whatsapp_web';
        const Icon = isBusiness ? Briefcase : isWeb ? Globe : MessageCircle;
        const colorClasses = isBusiness
          ? 'bg-teal-700 hover:bg-teal-600 text-white'
          : isWeb
            ? 'bg-navy-800 hover:bg-navy-700 dark:bg-navy-700 dark:hover:bg-navy-600 text-white'
            : 'bg-emerald-600 hover:bg-emerald-500 text-white';

        return (
          <a
            key={channel.id}
            href={link.href}
            {...(link.externalTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            title={
              channel.senderPhone
                ? `${channel.label} (${channel.senderPhone})`
                : channel.label
            }
            className={`btn-press inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap shadow-sm transition-colors ${colorClasses} ${
              compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
            } ${fullWidth ? 'w-full py-2.5 text-sm' : ''}`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[160px]">{channel.label}</span>
          </a>
        );
      })}
    </div>
  );
}
