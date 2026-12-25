import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../common/base.entity';

/**
 * Hội thoại trợ lý khách hàng (CHỈ lưu cho khách đã đăng nhập `Role.CUSTOMER`).
 * Khách vãng lai giữ hội thoại tạm trên trình duyệt, không lưu CSDL để giảm thiểu PII.
 */
@Entity('customer_chat_conversations')
@Index(['customerId', 'active'])
export class CustomerChatConversation extends BaseEntity {
  @Column({ type: 'int' })
  customerId: number;

  @Column({ type: 'int' })
  accountId: number;

  @Column({ type: 'varchar', length: 5, default: 'vi' })
  language: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ type: 'timestamptz' })
  lastMessageAt: Date;
}

/**
 * Tin nhắn trong hội thoại trợ lý khách hàng.
 * TUYỆT ĐỐI không lưu `actionToken`, `X-Chat-Session`, hay secret/PII thô.
 */
@Entity('customer_chat_messages')
@Index(['conversationId', 'id'])
export class CustomerChatMessage extends BaseEntity {
  @Column({ type: 'int' })
  conversationId: number;

  @ManyToOne(() => CustomerChatConversation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversationId' })
  conversation: CustomerChatConversation;

  @Column({ type: 'varchar', length: 12 })
  role: 'user' | 'assistant';

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'varchar', length: 12, nullable: true })
  mode: string | null;

  @Column({ type: 'jsonb', nullable: true })
  links: { label: string; to: string }[] | null;

  @Column({ type: 'jsonb', nullable: true })
  cards: { title: string; subtitle?: string; rows: { label: string; value: string; tone?: string }[] }[] | null;
}
