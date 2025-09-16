// src/entities/postgres/workflow-state.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

@Entity("workflow_states")
@Index(["workflowId", "status"])
@Index(["lastUpdated"])
export class WorkflowStateEntity {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ unique: true })
  @Index()
  workflowId: string;

  @Column("jsonb")
  state: any;

  @Column({ default: "pending" })
  status: string;

  @Column({ nullable: true })
  orderId: string;

  @Column({ nullable: true })
  customerId: string;

  @Column({ type: "decimal", precision: 10, scale: 2, nullable: true })
  amount: number;

  @Column({ nullable: true })
  source: string; // 'temporal', 'redis', 'fallback'

  @Column({ nullable: true })
  error: string;

  @Column({ default: 0 })
  retryCount: number;

  @Column({ nullable: true })
  lastRetryAt: Date;

  @Column({ nullable: true })
  completedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  lastUpdated: Date;

  // Metadata for recovery
  @Column("jsonb", { nullable: true })
  metadata: {
    lastActivity?: string;
    checkpointData?: any;
    failurePoint?: string;
    compensationActions?: string[];
  };
}
