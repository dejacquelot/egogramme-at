import type { UsageEvent, UsageRow } from "../../lib/usage-schema";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      usage_config: {
        Row: { id: boolean; activated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      usage_events: {
        Row: UsageRow
        Insert: UsageEvent & { audience: string }
        Update: never
        Relationships: []
      }
      report_downloads: {
        Row: { id: string; created_at: string; source: string; format: string }
        Insert: { id: string; source: string; format: string }
        Update: never
        Relationships: []
      }
      scout_results: {
        Row: { id: string; completed_at: string; members: Json }
        Insert: { id: string; completed_at: string; members: Json }
        Update: never
        Relationships: []
      }
      orientation_events: {
        Row: {
          id: string
          journey_id: string
          kind: string
          block: number | null
          attempt_id: string | null
          duration_ms: number | null
          created_at: string
        }
        Insert: {
          id: string
          journey_id: string
          kind: string
          block?: number | null
          attempt_id?: string | null
          duration_ms?: number | null
          created_at?: string
        }
        Update: {
          id?: string
          journey_id?: string
          kind?: string
          block?: number | null
          attempt_id?: string | null
          duration_ms?: number | null
          created_at?: string
        }
        Relationships: []
      }
      results: {
        Row: {
          contact_requested: boolean
          created_at: string
          first_name: string | null
          id: string
          ip_hash: string
          last_name: string | null
          phone: string | null
          scores: Json
        }
        Insert: {
          contact_requested?: boolean
          created_at?: string
          first_name?: string | null
          id?: string
          ip_hash: string
          last_name?: string | null
          phone?: string | null
          scores: Json
        }
        Update: {
          contact_requested?: boolean
          created_at?: string
          first_name?: string | null
          id?: string
          ip_hash?: string
          last_name?: string | null
          phone?: string | null
          scores?: Json
        }
        Relationships: []
      }
      visits: {
        Row: {
          created_at: string
          id: string
          ip_hash: string
          visit_date: string
        }
        Insert: {
          created_at?: string
          id?: string
          ip_hash: string
          visit_date?: string
        }
        Update: {
          created_at?: string
          id?: string
          ip_hash?: string
          visit_date?: string
        }
        Relationships: []
      }
      share_events: {
        Row: {
          id: string
          created_at: string
        }
        Insert: {
          id?: string
          created_at?: string
        }
        Update: {
          id?: string
          created_at?: string
        }
        Relationships: []
      }
      team_analyses: {
        Row: {
          id: string
          team_name: string
          member_ids: Json
          member_names: Json
          analysis: string
          created_at: string
        }
        Insert: {
          id?: string
          team_name?: string
          member_ids: Json
          member_names: Json
          analysis?: string
          created_at?: string
        }
        Update: {
          id?: string
          team_name?: string
          member_ids?: Json
          member_names?: Json
          analysis?: string
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      report_download_counts: {
        Args: { since_at: string }
        Returns: { source: string; format: string; total: number }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
