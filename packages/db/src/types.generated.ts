/**
 * GENERATED — do not edit.
 *
 *   npm run db:types
 *
 * Regenerate after every migration. A stale file here is a type system that
 * confidently describes a schema that no longer exists.
 *
 * Two things the generator cannot know, both handled in the schema rather than
 * worked around at call sites:
 *   - trigger-populated NOT NULL columns look required on insert, which is why
 *     items.sku and items.slug carry column defaults;
 *   - a view's nullability is unknowable, so every column of public_items
 *     arrives as `T | null`. Narrow once, in a typed query helper.
 */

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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      access_requests: {
        Row: {
          created_at: string
          email: string
          id: string
          ip_hash: string | null
          outcome: string
          settled_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          ip_hash?: string | null
          outcome: string
          settled_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          ip_hash?: string | null
          outcome?: string
          settled_at?: string | null
        }
        Relationships: []
      }
      activity_log: {
        Row: {
          action: Database["public"]["Enums"]["activity_action"]
          actor_id: string | null
          after: Json | null
          before: Json | null
          created_at: string
          entity: string
          entity_id: string
          id: number
          summary: string | null
        }
        Insert: {
          action: Database["public"]["Enums"]["activity_action"]
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          entity: string
          entity_id: string
          id?: never
          summary?: string | null
        }
        Update: {
          action?: Database["public"]["Enums"]["activity_action"]
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          entity?: string
          entity_id?: string
          id?: never
          summary?: string | null
        }
        Relationships: []
      }
      categories: {
        Row: {
          active: boolean
          blurb: string | null
          division_id: string
          icon: string
          id: string
          name: string
          position: number
          slug: string
        }
        Insert: {
          active?: boolean
          blurb?: string | null
          division_id: string
          icon?: string
          id?: string
          name: string
          position?: number
          slug: string
        }
        Update: {
          active?: boolean
          blurb?: string | null
          division_id?: string
          icon?: string
          id?: string
          name?: string
          position?: number
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      consignment_batches: {
        Row: {
          code: string
          created_at: string
          expense_treatment: string
          id: string
          received_on: string
          sequence_no: number
          supplier_bps: number
          supplier_id: string
          take_more_bps: number
        }
        Insert: {
          code?: never
          created_at?: string
          expense_treatment: string
          id?: string
          received_on: string
          sequence_no?: never
          supplier_bps: number
          supplier_id: string
          take_more_bps?: never
        }
        Update: {
          code?: never
          created_at?: string
          expense_treatment?: string
          id?: string
          received_on?: string
          sequence_no?: never
          supplier_bps?: number
          supplier_id?: string
          take_more_bps?: never
        }
        Relationships: [
          {
            foreignKeyName: "consignment_batches_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "consignment_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      consignment_expenses: {
        Row: {
          amount_cents: number
          batch_id: string
          created_at: string
          id: string
          incurred_on: string
          kind: string
          memo: string | null
          paid_by: string
          recorded_by: string | null
        }
        Insert: {
          amount_cents: number
          batch_id: string
          created_at?: string
          id: string
          incurred_on: string
          kind: string
          memo?: string | null
          paid_by: string
          recorded_by?: string | null
        }
        Update: {
          amount_cents?: number
          batch_id?: string
          created_at?: string
          id?: string
          incurred_on?: string
          kind?: string
          memo?: string | null
          paid_by?: string
          recorded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consignment_expenses_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "consignment_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      consignment_expense_units: {
        Row: {
          amount_cents: number
          batch_id: string
          expense_id: string
          unit_id: string
        }
        Insert: {
          amount_cents: number
          batch_id: string
          expense_id: string
          unit_id: string
        }
        Update: {
          amount_cents?: number
          batch_id?: string
          expense_id?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consignment_expense_units_expense_id_batch_id_fkey"
            columns: ["expense_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "consignment_expenses"
            referencedColumns: ["id", "batch_id"]
          },
          {
            foreignKeyName: "consignment_expense_units_unit_id_batch_id_fkey"
            columns: ["unit_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "item_units"
            referencedColumns: ["id", "consignment_batch_id"]
          },
        ]
      }
      consignment_payouts: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          method: string
          paid_on: string
          recorded_by: string | null
          reference: string
          supplier_id: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          id: string
          method: string
          paid_on: string
          recorded_by?: string | null
          reference: string
          supplier_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          method?: string
          paid_on?: string
          recorded_by?: string | null
          reference?: string
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consignment_payouts_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "consignment_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      consignment_suppliers: {
        Row: {
          created_at: string
          email: string | null
          id: string
          name: string
          payment_details: string | null
          phone: string | null
          private_notes: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          id?: string
          name: string
          payment_details?: string | null
          phone?: string | null
          private_notes?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          payment_details?: string | null
          phone?: string | null
          private_notes?: string | null
        }
        Relationships: []
      }
      cron_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: number
          job: string
          ok: boolean | null
          result: Json | null
          started_at: string
        }
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: never
          job: string
          ok?: boolean | null
          result?: Json | null
          started_at?: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: never
          job?: string
          ok?: boolean | null
          result?: Json | null
          started_at?: string
        }
        Relationships: []
      }
      divisions: {
        Row: {
          active: boolean
          blurb: string | null
          id: string
          name: string
          position: number
          slug: string
        }
        Insert: {
          active?: boolean
          blurb?: string | null
          id?: string
          name: string
          position?: number
          slug: string
        }
        Update: {
          active?: boolean
          blurb?: string | null
          id?: string
          name?: string
          position?: number
          slug?: string
        }
        Relationships: []
      }
      item_costs: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          id: string
          incurred_on: string
          item_id: string
          kind: Database["public"]["Enums"]["cost_kind"]
          labour_hours: number | null
          note: string | null
          purchase_line_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          id?: string
          incurred_on?: string
          item_id: string
          kind: Database["public"]["Enums"]["cost_kind"]
          labour_hours?: number | null
          note?: string | null
          purchase_line_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          id?: string
          incurred_on?: string
          item_id?: string
          kind?: Database["public"]["Enums"]["cost_kind"]
          labour_hours?: number | null
          note?: string | null
          purchase_line_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "item_costs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_costs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_costs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_costs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_costs_purchase_line_id_fkey"
            columns: ["purchase_line_id"]
            isOneToOne: true
            referencedRelation: "purchase_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_costs_purchase_line_id_fkey"
            columns: ["purchase_line_id"]
            isOneToOne: true
            referencedRelation: "purchase_register_entries"
            referencedColumns: ["line_id"]
          },
        ]
      }
      item_media: {
        Row: {
          alt_text: string | null
          created_at: string
          duration_seconds: number | null
          external_url: string | null
          height: number | null
          id: string
          is_placeholder: boolean
          item_id: string
          kind: Database["public"]["Enums"]["media_kind"]
          position: number
          storage_path: string | null
          width: number | null
        }
        Insert: {
          alt_text?: string | null
          created_at?: string
          duration_seconds?: number | null
          external_url?: string | null
          height?: number | null
          id?: string
          is_placeholder?: boolean
          item_id: string
          kind?: Database["public"]["Enums"]["media_kind"]
          position?: number
          storage_path?: string | null
          width?: number | null
        }
        Update: {
          alt_text?: string | null
          created_at?: string
          duration_seconds?: number | null
          external_url?: string | null
          height?: number | null
          id?: string
          is_placeholder?: boolean
          item_id?: string
          kind?: Database["public"]["Enums"]["media_kind"]
          position?: number
          storage_path?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
        ]
      }
      item_status_transitions: {
        Row: {
          from_status: Database["public"]["Enums"]["item_status"]
          label: string
          min_role: Database["public"]["Enums"]["app_role"]
          to_status: Database["public"]["Enums"]["item_status"]
        }
        Insert: {
          from_status: Database["public"]["Enums"]["item_status"]
          label: string
          min_role: Database["public"]["Enums"]["app_role"]
          to_status: Database["public"]["Enums"]["item_status"]
        }
        Update: {
          from_status?: Database["public"]["Enums"]["item_status"]
          label?: string
          min_role?: Database["public"]["Enums"]["app_role"]
          to_status?: Database["public"]["Enums"]["item_status"]
        }
        Relationships: []
      }
      item_tags: {
        Row: {
          item_id: string
          tag_id: string
        }
        Insert: {
          item_id: string
          tag_id: string
        }
        Update: {
          item_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_tags_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_tags_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_tags_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_tags_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      item_units: {
        Row: {
          code: string
          consignment_batch_id: string | null
          consignment_returned_at: string | null
          current_order_line_id: string | null
          id: string
          item_id: string
          retired_at: string | null
          sale_price_cents: number | null
          sold_at: string | null
          status: Database["public"]["Enums"]["item_status"]
          unit_number: number
        }
        Insert: {
          code: string
          consignment_batch_id?: string | null
          consignment_returned_at?: string | null
          current_order_line_id?: string | null
          id?: string
          item_id: string
          retired_at?: string | null
          sale_price_cents?: number | null
          sold_at?: string | null
          status: Database["public"]["Enums"]["item_status"]
          unit_number: number
        }
        Update: {
          code?: string
          consignment_batch_id?: string | null
          consignment_returned_at?: string | null
          current_order_line_id?: string | null
          id?: string
          item_id?: string
          retired_at?: string | null
          sale_price_cents?: number | null
          sold_at?: string | null
          status?: Database["public"]["Enums"]["item_status"]
          unit_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_units_consignment_batch_id_fkey"
            columns: ["consignment_batch_id"]
            isOneToOne: false
            referencedRelation: "consignment_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_units_current_order_line_id_fkey"
            columns: ["current_order_line_id"]
            isOneToOne: true
            referencedRelation: "order_line_economics"
            referencedColumns: ["line_id"]
          },
          {
            foreignKeyName: "item_units_current_order_line_id_fkey"
            columns: ["current_order_line_id"]
            isOneToOne: true
            referencedRelation: "order_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          arrived_at: string
          available_quantity: number
          brand: string | null
          capacity: string | null
          category_id: string | null
          condition_grade: Database["public"]["Enums"]["condition_grade"] | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          depth_mm: number | null
          description: string | null
          featured: boolean
          height_mm: number | null
          id: string
          list_price_cents: number | null
          model: string | null
          power: string | null
          private_notes: string | null
          published_at: string | null
          reserved_until: string | null
          retail_price_cents: number | null
          sale_price_cents: number | null
          sku: string
          slug: string
          sold_at: string | null
          specs: Json
          status: Database["public"]["Enums"]["item_status"]
          stock_quantity: number | null
          subcategory_id: string | null
          title: string
          updated_at: string
          website_availability: string
          weight_kg: number | null
          width_mm: number | null
          workshop_notes: string[]
        }
        Insert: {
          arrived_at?: string
          available_quantity?: number
          brand?: string | null
          capacity?: string | null
          category_id?: string | null
          condition_grade?:
            | Database["public"]["Enums"]["condition_grade"]
            | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          depth_mm?: number | null
          description?: string | null
          featured?: boolean
          height_mm?: number | null
          id?: string
          list_price_cents?: number | null
          model?: string | null
          power?: string | null
          private_notes?: string | null
          published_at?: string | null
          reserved_until?: string | null
          retail_price_cents?: number | null
          sale_price_cents?: number | null
          sku?: string
          slug?: string
          sold_at?: string | null
          specs?: Json
          status?: Database["public"]["Enums"]["item_status"]
          stock_quantity?: number | null
          subcategory_id?: string | null
          title?: string
          updated_at?: string
          website_availability?: string
          weight_kg?: number | null
          width_mm?: number | null
          workshop_notes?: string[]
        }
        Update: {
          arrived_at?: string
          available_quantity?: number
          brand?: string | null
          capacity?: string | null
          category_id?: string | null
          condition_grade?:
            | Database["public"]["Enums"]["condition_grade"]
            | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          depth_mm?: number | null
          description?: string | null
          featured?: boolean
          height_mm?: number | null
          id?: string
          list_price_cents?: number | null
          model?: string | null
          power?: string | null
          private_notes?: string | null
          published_at?: string | null
          reserved_until?: string | null
          retail_price_cents?: number | null
          sale_price_cents?: number | null
          sku?: string
          slug?: string
          sold_at?: string | null
          specs?: Json
          status?: Database["public"]["Enums"]["item_status"]
          stock_quantity?: number | null
          subcategory_id?: string | null
          title?: string
          updated_at?: string
          website_availability?: string
          weight_kg?: number | null
          width_mm?: number | null
          workshop_notes?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "money_by_category"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "public_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_subcategory_matches_category"
            columns: ["subcategory_id", "category_id"]
            isOneToOne: false
            referencedRelation: "subcategories"
            referencedColumns: ["id", "category_id"]
          },
        ]
      }
      lead_events: {
        Row: {
          actor_id: string | null
          body: string | null
          created_at: string
          id: string
          item_id: string | null
          kind: Database["public"]["Enums"]["lead_event_kind"]
          lead_id: string
        }
        Insert: {
          actor_id?: string | null
          body?: string | null
          created_at?: string
          id?: string
          item_id?: string | null
          kind: Database["public"]["Enums"]["lead_event_kind"]
          lead_id: string
        }
        Update: {
          actor_id?: string | null
          body?: string | null
          created_at?: string
          id?: string
          item_id?: string | null
          kind?: Database["public"]["Enums"]["lead_event_kind"]
          lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "staff_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "lead_events_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "lead_events_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "lead_events_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_events_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "lead_demand"
            referencedColumns: ["lead_id"]
          },
          {
            foreignKeyName: "lead_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_interest_tags: {
        Row: {
          interest_id: string
          legacy_subcategory_slug: string | null
          tag_id: string
        }
        Insert: {
          interest_id: string
          legacy_subcategory_slug?: string | null
          tag_id: string
        }
        Update: {
          interest_id?: string
          legacy_subcategory_slug?: string | null
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_interest_tags_interest_id_fkey"
            columns: ["interest_id"]
            isOneToOne: false
            referencedRelation: "lead_demand"
            referencedColumns: ["interest_id"]
          },
          {
            foreignKeyName: "lead_interest_tags_interest_id_fkey"
            columns: ["interest_id"]
            isOneToOne: false
            referencedRelation: "lead_interests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interest_tags_legacy_subcategory_slug_fkey"
            columns: ["legacy_subcategory_slug"]
            isOneToOne: false
            referencedRelation: "subcategories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "lead_interest_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_interests: {
        Row: {
          active: boolean
          budget_max_cents: number | null
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string
          fulfilled_at: string | null
          fulfilled_by_item_id: string | null
          id: string
          item_id: string | null
          lead_id: string
          min_grade: Database["public"]["Enums"]["condition_grade"] | null
          search_vector: unknown
          subcategory_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          budget_max_cents?: number | null
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          fulfilled_at?: string | null
          fulfilled_by_item_id?: string | null
          id?: string
          item_id?: string | null
          lead_id: string
          min_grade?: Database["public"]["Enums"]["condition_grade"] | null
          search_vector?: unknown
          subcategory_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          budget_max_cents?: number | null
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          fulfilled_at?: string | null
          fulfilled_by_item_id?: string | null
          id?: string
          item_id?: string | null
          lead_id?: string
          min_grade?: Database["public"]["Enums"]["condition_grade"] | null
          search_vector?: unknown
          subcategory_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "money_by_category"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "public_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_fulfilled_by_item_id_fkey"
            columns: ["fulfilled_by_item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "lead_interests_fulfilled_by_item_id_fkey"
            columns: ["fulfilled_by_item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "lead_interests_fulfilled_by_item_id_fkey"
            columns: ["fulfilled_by_item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_fulfilled_by_item_id_fkey"
            columns: ["fulfilled_by_item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "lead_interests_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "lead_interests_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "lead_demand"
            referencedColumns: ["lead_id"]
          },
          {
            foreignKeyName: "lead_interests_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_subcategory_matches_category"
            columns: ["subcategory_id", "category_id"]
            isOneToOne: false
            referencedRelation: "subcategories"
            referencedColumns: ["id", "category_id"]
          },
        ]
      }
      leads: {
        Row: {
          billing_address: string | null
          birthday: string | null
          business_name: string | null
          business_registration_number: string | null
          consent_source: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          email: string | null
          email_consent_at: string | null
          extra: Json
          full_name: string | null
          id: string
          last_contacted_at: string | null
          notes: string | null
          owner_id: string | null
          phone: string | null
          phone_e164: string | null
          source: Database["public"]["Enums"]["lead_source"]
          status: Database["public"]["Enums"]["lead_status"]
          unsubscribe_token: string
          unsubscribed_at: string | null
          updated_at: string
          vat_number: string | null
          whatsapp_consent_at: string | null
        }
        Insert: {
          billing_address?: string | null
          birthday?: string | null
          business_name?: string | null
          business_registration_number?: string | null
          consent_source?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          email_consent_at?: string | null
          extra?: Json
          full_name?: string | null
          id?: string
          last_contacted_at?: string | null
          notes?: string | null
          owner_id?: string | null
          phone?: string | null
          phone_e164?: string | null
          source?: Database["public"]["Enums"]["lead_source"]
          status?: Database["public"]["Enums"]["lead_status"]
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
          vat_number?: string | null
          whatsapp_consent_at?: string | null
        }
        Update: {
          billing_address?: string | null
          birthday?: string | null
          business_name?: string | null
          business_registration_number?: string | null
          consent_source?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          email_consent_at?: string | null
          extra?: Json
          full_name?: string | null
          id?: string
          last_contacted_at?: string | null
          notes?: string | null
          owner_id?: string | null
          phone?: string | null
          phone_e164?: string | null
          source?: Database["public"]["Enums"]["lead_source"]
          status?: Database["public"]["Enums"]["lead_status"]
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
          vat_number?: string | null
          whatsapp_consent_at?: string | null
        }
        Relationships: []
      }
      order_invoices: {
        Row: {
          balance_cents: number | null
          document: Json
          id: string
          issued_at: string
          issued_by: string | null
          kind: string
          number: string
          order_id: string
          received_cents: number | null
          share_token: string
          supersedes: string | null
          total_cents: number
          warranty_notice: string | null
        }
        Insert: {
          balance_cents?: number | null
          document: Json
          id?: string
          issued_at?: string
          issued_by?: string | null
          kind: string
          number: string
          order_id: string
          received_cents?: number | null
          share_token?: string
          supersedes?: string | null
          total_cents: number
          warranty_notice?: string | null
        }
        Update: {
          balance_cents?: number | null
          document?: Json
          id?: string
          issued_at?: string
          issued_by?: string | null
          kind?: string
          number?: string
          order_id?: string
          received_cents?: number | null
          share_token?: string
          supersedes?: string | null
          total_cents?: number
          warranty_notice?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_economics"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_invoices_supersedes_fkey"
            columns: ["supersedes"]
            isOneToOne: false
            referencedRelation: "order_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      order_lines: {
        Row: {
          agreed_price_cents: number | null
          consignment_paid_price_cents: number | null
          created_at: string
          held_from_status: Database["public"]["Enums"]["item_status"] | null
          id: string
          item_id: string
          item_unit_id: string
          list_price_cents: number
          order_id: string
          position: number
          retail_price_cents: number | null
          sold_price_cents: number | null
          unit_code: string
        }
        Insert: {
          agreed_price_cents?: number | null
          consignment_paid_price_cents?: number | null
          created_at?: string
          held_from_status?: Database["public"]["Enums"]["item_status"] | null
          id?: string
          item_id: string
          item_unit_id: string
          list_price_cents: number
          order_id: string
          position?: number
          retail_price_cents?: number | null
          sold_price_cents?: number | null
          unit_code: string
        }
        Update: {
          agreed_price_cents?: number | null
          consignment_paid_price_cents?: number | null
          created_at?: string
          held_from_status?: Database["public"]["Enums"]["item_status"] | null
          id?: string
          item_id?: string
          item_unit_id?: string
          list_price_cents?: number
          order_id?: string
          position?: number
          retail_price_cents?: number | null
          sold_price_cents?: number | null
          unit_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_economics"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_unit_listing_fk"
            columns: ["item_unit_id", "item_id"]
            isOneToOne: false
            referencedRelation: "item_units"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "order_lines_unit_listing_fk"
            columns: ["item_unit_id", "item_id"]
            isOneToOne: false
            referencedRelation: "unit_costs"
            referencedColumns: ["id", "item_id"]
          },
        ]
      }
      order_receipts: {
        Row: {
          amount_cents: number
          entry_kind: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          order_id: string
          received_on: string
          recorded_at: string
          recorded_by: string | null
          reference: string
          request_id: string
        }
        Insert: {
          amount_cents: number
          entry_kind: string
          id?: string
          method: Database["public"]["Enums"]["payment_method"]
          order_id: string
          received_on: string
          recorded_at?: string
          recorded_by?: string | null
          reference: string
          request_id: string
        }
        Update: {
          amount_cents?: number
          entry_kind?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          order_id?: string
          received_on?: string
          recorded_at?: string
          recorded_by?: string | null
          reference?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_receipts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_economics"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_receipts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          charged_total_cents: number | null
          code: string
          created_at: string
          created_by: string | null
          delivery: boolean
          delivery_address: string | null
          delivery_fee_cents: number
          delivery_fee_mode: string
          delivery_km: number | null
          delivery_km_source: string | null
          hire_end: string | null
          hire_returned_at: string | null
          hire_start: string | null
          id: string
          installation_accepted: boolean
          installation_quote_cents: number | null
          kind: string
          lead_id: string | null
          notes: string | null
          paid_at: string | null
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          payment_reference: string | null
          plan_confirmed_at: string | null
          plan_deposit_cents: number | null
          plan_final_due: string | null
          plan_months: number | null
          plan_payment_day: number | null
          plan_start: string | null
          private_notes: string | null
          purchase_option: string | null
          sale_plan: string | null
          sales_channel: string | null
          sales_channel_reference: string | null
          sold_by: string | null
          sold_total_cents: number | null
          status: Database["public"]["Enums"]["order_status"]
          updated_at: string
          void_reason: string | null
          voided_at: string | null
        }
        Insert: {
          charged_total_cents?: number | null
          code?: string
          created_at?: string
          created_by?: string | null
          delivery?: boolean
          delivery_address?: string | null
          delivery_fee_cents?: number
          delivery_fee_mode?: string
          delivery_km?: number | null
          delivery_km_source?: string | null
          hire_end?: string | null
          hire_returned_at?: string | null
          hire_start?: string | null
          id?: string
          installation_accepted?: boolean
          installation_quote_cents?: number | null
          kind?: string
          lead_id?: string | null
          notes?: string | null
          paid_at?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_reference?: string | null
          plan_confirmed_at?: string | null
          plan_deposit_cents?: number | null
          plan_final_due?: string | null
          plan_months?: number | null
          plan_payment_day?: number | null
          plan_start?: string | null
          private_notes?: string | null
          purchase_option?: string | null
          sale_plan?: string | null
          sales_channel?: string | null
          sales_channel_reference?: string | null
          sold_by?: string | null
          sold_total_cents?: number | null
          status?: Database["public"]["Enums"]["order_status"]
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          charged_total_cents?: number | null
          code?: string
          created_at?: string
          created_by?: string | null
          delivery?: boolean
          delivery_address?: string | null
          delivery_fee_cents?: number
          delivery_fee_mode?: string
          delivery_km?: number | null
          delivery_km_source?: string | null
          hire_end?: string | null
          hire_returned_at?: string | null
          hire_start?: string | null
          id?: string
          installation_accepted?: boolean
          installation_quote_cents?: number | null
          kind?: string
          lead_id?: string | null
          notes?: string | null
          paid_at?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_reference?: string | null
          plan_confirmed_at?: string | null
          plan_deposit_cents?: number | null
          plan_final_due?: string | null
          plan_months?: number | null
          plan_payment_day?: number | null
          plan_start?: string | null
          private_notes?: string | null
          purchase_option?: string | null
          sale_plan?: string | null
          sales_channel?: string | null
          sales_channel_reference?: string | null
          sold_by?: string | null
          sold_total_cents?: number | null
          status?: Database["public"]["Enums"]["order_status"]
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "lead_demand"
            referencedColumns: ["lead_id"]
          },
          {
            foreignKeyName: "orders_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_campaigns: {
        Row: {
          audience: Json
          channel: Database["public"]["Enums"]["outreach_channel"]
          created_at: string
          created_by: string | null
          error: string | null
          id: string
          intro: string | null
          item_ids: string[]
          name: string
          recipient_count: number | null
          sent_at: string | null
          sent_by: string | null
          state: Database["public"]["Enums"]["campaign_state"]
          subject: string
          updated_at: string
        }
        Insert: {
          audience?: Json
          channel?: Database["public"]["Enums"]["outreach_channel"]
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          intro?: string | null
          item_ids?: string[]
          name: string
          recipient_count?: number | null
          sent_at?: string | null
          sent_by?: string | null
          state?: Database["public"]["Enums"]["campaign_state"]
          subject: string
          updated_at?: string
        }
        Update: {
          audience?: Json
          channel?: Database["public"]["Enums"]["outreach_channel"]
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          intro?: string | null
          item_ids?: string[]
          name?: string
          recipient_count?: number | null
          sent_at?: string | null
          sent_by?: string | null
          state?: Database["public"]["Enums"]["campaign_state"]
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      outreach_messages: {
        Row: {
          body: string | null
          campaign_id: string | null
          channel: Database["public"]["Enums"]["outreach_channel"]
          claimed_at: string | null
          created_at: string
          error: string | null
          id: string
          interest_id: string | null
          item_id: string | null
          lead_id: string
          match_score: number | null
          reason: string | null
          sent_at: string | null
          sent_by: string | null
          skipped_reason: string | null
          state: Database["public"]["Enums"]["outreach_state"]
          updated_at: string
        }
        Insert: {
          body?: string | null
          campaign_id?: string | null
          channel: Database["public"]["Enums"]["outreach_channel"]
          claimed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          interest_id?: string | null
          item_id?: string | null
          lead_id: string
          match_score?: number | null
          reason?: string | null
          sent_at?: string | null
          sent_by?: string | null
          skipped_reason?: string | null
          state?: Database["public"]["Enums"]["outreach_state"]
          updated_at?: string
        }
        Update: {
          body?: string | null
          campaign_id?: string | null
          channel?: Database["public"]["Enums"]["outreach_channel"]
          claimed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          interest_id?: string | null
          item_id?: string | null
          lead_id?: string
          match_score?: number | null
          reason?: string | null
          sent_at?: string | null
          sent_by?: string | null
          skipped_reason?: string | null
          state?: Database["public"]["Enums"]["outreach_state"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_messages_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "outreach_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_interest_id_fkey"
            columns: ["interest_id"]
            isOneToOne: false
            referencedRelation: "lead_demand"
            referencedColumns: ["interest_id"]
          },
          {
            foreignKeyName: "outreach_messages_interest_id_fkey"
            columns: ["interest_id"]
            isOneToOne: false
            referencedRelation: "lead_interests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "outreach_messages_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "outreach_messages_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "lead_demand"
            referencedColumns: ["lead_id"]
          },
          {
            foreignKeyName: "outreach_messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_access: {
        Row: {
          granted_at: string
          granted_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "staff_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      purchase_audit: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string | null
          after_state: Json | null
          before_state: Json | null
          entity: string
          happened_at: string
          id: string
          purchase_id: string | null
          seller_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_name?: string | null
          after_state?: Json | null
          before_state?: Json | null
          entity: string
          happened_at?: string
          id?: string
          purchase_id?: string | null
          seller_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string | null
          after_state?: Json | null
          before_state?: Json | null
          entity?: string
          happened_at?: string
          id?: string
          purchase_id?: string | null
          seller_id?: string | null
        }
        Relationships: []
      }
      purchase_documents: {
        Row: {
          archived_reason: string | null
          category: string
          content_type: string
          created_at: string
          file_name: string
          id: string
          line_id: string | null
          object_key: string
          purchase_id: string
          ready_at: string | null
          size_bytes: number
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          archived_reason?: string | null
          category: string
          content_type: string
          created_at?: string
          file_name: string
          id: string
          line_id?: string | null
          object_key?: never
          purchase_id: string
          ready_at?: string | null
          size_bytes: number
          uploaded_by?: string | null
        }
        Update: {
          archived_reason?: string | null
          category?: string
          content_type?: string
          created_at?: string
          file_name?: string
          id?: string
          line_id?: string | null
          object_key?: never
          purchase_id?: string
          ready_at?: string | null
          size_bytes?: number
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_documents_line_id_purchase_id_fkey"
            columns: ["line_id", "purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_lines"
            referencedColumns: ["id", "purchase_id"]
          },
          {
            foreignKeyName: "purchase_documents_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_register_entries"
            referencedColumns: ["purchase_id"]
          },
          {
            foreignKeyName: "purchase_documents_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_forms: {
        Row: {
          id: string
          issued_at: string
          issued_by: string | null
          purchase_id: string
          revision: number
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          id?: string
          issued_at?: string
          issued_by?: string | null
          purchase_id: string
          revision: number
          snapshot: NonNullable<Json>
        }
        Update: {
          id?: string
          issued_at?: string
          issued_by?: string | null
          purchase_id?: string
          revision?: number
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "purchase_forms_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_register_entries"
            referencedColumns: ["purchase_id"]
          },
          {
            foreignKeyName: "purchase_forms_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_lines: {
        Row: {
          form_line_number: number
          brand: string | null
          cleaning_cents: number
          condition: string
          created_at: string
          description: string
          id: string
          identifying_features: string
          item_id: string
          model: string | null
          other_cents: number
          other_note: string | null
          paper_item_number: string | null
          posts_to_stock: boolean
          price_cents: number | null
          purchase_id: string
          quantity: number
          repairs_cents: number
          repairs_note: string | null
          separate_costs_cents: number | null
          stock_code: string
          total_cost_cents: number | null
          transport_cents: number
          updated_at: string
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          form_line_number: number
          brand?: string | null
          cleaning_cents?: number
          condition: string
          created_at?: string
          description: string
          id: string
          identifying_features: string
          item_id: string
          model?: string | null
          other_cents?: number
          other_note?: string | null
          paper_item_number?: string | null
          posts_to_stock?: boolean
          price_cents?: number | null
          purchase_id: string
          quantity: number
          repairs_cents?: number
          repairs_note?: string | null
          separate_costs_cents?: never
          stock_code: string
          total_cost_cents?: never
          transport_cents?: number
          updated_at?: string
          void_reason?: string | null
        }
        Update: {
          form_line_number?: number
          brand?: string | null
          cleaning_cents?: number
          condition?: string
          created_at?: string
          description?: string
          id?: string
          identifying_features?: string
          item_id?: string
          model?: string | null
          other_cents?: number
          other_note?: string | null
          paper_item_number?: string | null
          posts_to_stock?: boolean
          price_cents?: number | null
          purchase_id?: string
          quantity?: number
          repairs_cents?: number
          repairs_note?: string | null
          separate_costs_cents?: never
          stock_code?: string
          total_cost_cents?: never
          transport_cents?: number
          updated_at?: string
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "purchase_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "purchase_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_lines_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_register_entries"
            referencedColumns: ["purchase_id"]
          },
          {
            foreignKeyName: "purchase_lines_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_payments: {
        Row: {
          amount_cents: number
          id: string
          method: string
          paid_at: string
          purchase_id: string
          recorded_at: string
          recorded_by: string | null
          reference: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          id: string
          method: string
          paid_at: string
          purchase_id: string
          recorded_at?: string
          recorded_by?: string | null
          reference?: string | null
          void_reason?: string | null
        }
        Update: {
          amount_cents?: number
          id?: string
          method?: string
          paid_at?: string
          purchase_id?: string
          recorded_at?: string
          recorded_by?: string | null
          reference?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_payments_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_register_entries"
            referencedColumns: ["purchase_id"]
          },
          {
            foreignKeyName: "purchase_payments_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_sellers: {
        Row: {
          address: string
          created_at: string
          document_key: string | null
          document_number: string
          document_type: string
          email: string | null
          full_name: string
          id: string
          issuing_country: string
          telephone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          created_at?: string
          document_key?: never
          document_number: string
          document_type: string
          email?: string | null
          full_name: string
          id?: string
          issuing_country: string
          telephone: string
          updated_at?: string
        }
        Update: {
          address?: string
          created_at?: string
          document_key?: never
          document_number?: string
          document_type?: string
          email?: string | null
          full_name?: string
          id?: string
          issuing_country?: string
          telephone?: string
          updated_at?: string
        }
        Relationships: []
      }
      purchase_units: {
        Row: {
          disposal_details: string | null
          disposal_recipient: Json | null
          disposal_sold_at: string | null
          disposal_staff: string | null
          disposed_at: string | null
          item_id: string
          line_id: string
          purchase_id: string
          released_at: string | null
          unit_code: string
          unit_id: string
        }
        ComputedFields: never
        Insert: {
          disposal_details?: string | null
          disposal_recipient?: Json | null
          disposal_sold_at?: string | null
          disposal_staff?: string | null
          disposed_at?: string | null
          item_id: string
          line_id: string
          purchase_id: string
          released_at?: string | null
          unit_code: string
          unit_id: string
        }
        Update: {
          disposal_details?: string | null
          disposal_recipient?: Json | null
          disposal_sold_at?: string | null
          disposal_staff?: string | null
          disposed_at?: string | null
          item_id?: string
          line_id?: string
          purchase_id?: string
          released_at?: string | null
          unit_code?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_units_line_id_item_id_fkey"
            columns: ["line_id", "item_id"]
            isOneToOne: false
            referencedRelation: "purchase_lines"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "purchase_units_line_id_purchase_id_fkey"
            columns: ["line_id", "purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_lines"
            referencedColumns: ["id", "purchase_id"]
          },
          {
            foreignKeyName: "purchase_units_unit_id_item_id_fkey"
            columns: ["unit_id", "item_id"]
            isOneToOne: false
            referencedRelation: "consignment_unit_accounts"
            referencedColumns: ["unit_id", "item_id"]
          },
          {
            foreignKeyName: "purchase_units_unit_id_item_id_fkey"
            columns: ["unit_id", "item_id"]
            isOneToOne: false
            referencedRelation: "item_units"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "purchase_units_unit_id_item_id_fkey"
            columns: ["unit_id", "item_id"]
            isOneToOne: false
            referencedRelation: "unit_costs"
            referencedColumns: ["id", "item_id"]
          },
        ]
      }
      purchases: {
        Row: {
          visit_details: Json
          balance_cents: number | null
          created_at: string
          created_by: string | null
          id: string
          identity_check: string
          number: number
          paid_cents: number
          paper_reference: string | null
          price_cents: number
          purchase_number: string | null
          purchased_at: string
          seller_id: string
          seller_snapshot: NonNullable<Json>
          staff_id: string | null
          staff_name: string
          updated_at: string
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          visit_details?: Json
          balance_cents?: never
          created_at?: string
          created_by?: string | null
          id: string
          identity_check: string
          number: number
          paid_cents?: number
          paper_reference?: string | null
          price_cents: number
          purchase_number?: never
          purchased_at: string
          seller_id: string
          seller_snapshot: NonNullable<Json>
          staff_id?: string | null
          staff_name: string
          updated_at?: string
          void_reason?: string | null
        }
        Update: {
          visit_details?: Json
          balance_cents?: never
          created_at?: string
          created_by?: string | null
          id?: string
          identity_check?: string
          number?: number
          paid_cents?: number
          paper_reference?: string | null
          price_cents?: number
          purchase_number?: never
          purchased_at?: string
          seller_id?: string
          seller_snapshot?: NonNullable<Json>
          staff_id?: string | null
          staff_name?: string
          updated_at?: string
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchases_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "purchase_sellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      quote_lines: {
        Row: {
          description: string
          id: string
          item_id: string
          item_unit_id: string
          position: number
          price_cents: number
          quote_id: string
          unit_code: string
        }
        Insert: {
          description: string
          id?: string
          item_id: string
          item_unit_id: string
          position: number
          price_cents: number
          quote_id: string
          unit_code: string
        }
        Update: {
          description?: string
          id?: string
          item_id?: string
          item_unit_id?: string
          position?: number
          price_cents?: number
          quote_id?: string
          unit_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_lines_item_unit_id_item_id_fkey"
            columns: ["item_unit_id", "item_id"]
            isOneToOne: false
            referencedRelation: "item_units"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "quote_lines_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          code: string
          converted_order_id: string | null
          created_at: string
          document: Json | null
          id: string
          issued_at: string | null
          lead_id: string | null
          sequence_no: number
        }
        Insert: {
          code?: never
          converted_order_id?: string | null
          created_at?: string
          document?: Json | null
          id?: string
          issued_at?: string | null
          lead_id?: string | null
          sequence_no?: never
        }
        Update: {
          code?: never
          converted_order_id?: string | null
          created_at?: string
          document?: Json | null
          id?: string
          issued_at?: string | null
          lead_id?: string | null
          sequence_no?: never
        }
        Relationships: [
          {
            foreignKeyName: "quotes_converted_order_id_fkey"
            columns: ["converted_order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_profiles: {
        Row: {
          active: boolean
          approved_at: string | null
          created_at: string
          full_name: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          approved_at?: string | null
          created_at?: string
          full_name: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          approved_at?: string | null
          created_at?: string
          full_name?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      subcategories: {
        Row: {
          active: boolean
          category_id: string
          id: string
          name: string
          position: number
          slug: string
        }
        Insert: {
          active?: boolean
          category_id: string
          id?: string
          name: string
          position?: number
          slug: string
        }
        Update: {
          active?: boolean
          category_id?: string
          id?: string
          name?: string
          position?: number
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "subcategories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subcategories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "subcategories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "money_by_category"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "subcategories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "public_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          active: boolean
          category_ids: string[]
          id: string
          name: string
          position: number
          slug: string
        }
        Insert: {
          active?: boolean
          category_ids?: string[]
          id?: string
          name: string
          position?: number
          slug: string
        }
        Update: {
          active?: boolean
          category_ids?: string[]
          id?: string
          name?: string
          position?: number
          slug?: string
        }
        Relationships: []
      }
    }
    Views: {
      consignment_unit_accounts: {
        Row: {
          batch_code: string | null
          batch_id: string | null
          collected_goods_cents: number | null
          expense_treatment: string | null
          expenses_cents: number | null
          item_id: string | null
          order_code: string | null
          order_id: string | null
          received_on: string | null
          reimbursed_cents: number | null
          selling_price_cents: number | null
          stock_state: string | null
          supplier_bps: number | null
          supplier_earned_cents: number | null
          supplier_expenses_cents: number | null
          supplier_id: string | null
          supplier_reimbursed_cents: number | null
          supplier_share_cents: number | null
          take_more_bps: number | null
          take_more_share_cents: number | null
          title: string | null
          unit_code: string | null
          unit_id: string | null
        }
        Relationships: []
      }
      consignment_cancelled_sales: {
        Row: {
          id: string | null
          order_code: string | null
          order_id: string | null
          selling_price_cents: number | null
          supplier_id: string | null
          unit_code: string | null
          voided_at: string | null
        }
        Relationships: []
      }
      item_analytics: {
        Row: {
          arrived_at: string | null
          category: string | null
          category_id: string | null
          cost_auction_cents: number | null
          cost_cents: number | null
          cost_delivery_cents: number | null
          cost_labour_cents: number | null
          cost_other_cents: number | null
          cost_parts_cents: number | null
          cost_premium_cents: number | null
          cost_workshop_cents: number | null
          created_at: string | null
          days_on_shelf: number | null
          days_to_sale: number | null
          is_sold: boolean | null
          item_id: string | null
          labour_hours: number | null
          margin_cents: number | null
          price_cents: number | null
          published_at: string | null
          revenue_cents: number | null
          sku: string | null
          sold_at: string | null
          status: Database["public"]["Enums"]["item_status"] | null
          subcategory: string | null
          subcategory_id: string | null
          tied_up_cents: number | null
          title: string | null
          unrealised_margin_cents: number | null
        }
        Relationships: []
      }
      item_economics: {
        Row: {
          arrived_at: string | null
          days_to_sale: number | null
          item_id: string | null
          list_price_cents: number | null
          margin_cents: number | null
          margin_percent: number | null
          sale_price_cents: number | null
          sku: string | null
          slug: string | null
          sold_at: string | null
          status: Database["public"]["Enums"]["item_status"] | null
          title: string | null
          total_cost_cents: number | null
        }
        Relationships: []
      }
      lead_demand: {
        Row: {
          budget_max_cents: number | null
          category: string | null
          category_id: string | null
          contactable: boolean | null
          interest_id: string | null
          is_customer: boolean | null
          last_contacted_at: string | null
          lead_created_at: string | null
          lead_id: string | null
          lead_source: Database["public"]["Enums"]["lead_source"] | null
          lead_status: Database["public"]["Enums"]["lead_status"] | null
          subcategory: string | null
          subcategory_id: string | null
          unsubscribed: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "money_by_category"
            referencedColumns: ["category_id"]
          },
          {
            foreignKeyName: "lead_interests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "public_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_interests_subcategory_matches_category"
            columns: ["subcategory_id", "category_id"]
            isOneToOne: false
            referencedRelation: "subcategories"
            referencedColumns: ["id", "category_id"]
          },
        ]
      }
      money_by_category: {
        Row: {
          avg_days_to_sale: number | null
          category: string | null
          category_id: string | null
          cost_cents: number | null
          margin_cents: number | null
          revenue_cents: number | null
          sell_through_percent: number | null
          tied_up_cents: number | null
          units_in_stock: number | null
          units_sold: number | null
          units_total: number | null
        }
        Relationships: []
      }
      money_by_month: {
        Row: {
          avg_days_to_sale: number | null
          cost_cents: number | null
          margin_cents: number | null
          margin_percent: number | null
          month: string | null
          revenue_cents: number | null
          units_sold: number | null
        }
        Relationships: []
      }
      money_position: {
        Row: {
          aged_stock_cents: number | null
          aged_units: number | null
          avg_days_to_sale: number | null
          margin_30d_cents: number | null
          margin_all_time_cents: number | null
          revenue_all_time_cents: number | null
          tied_up_cents: number | null
          units_in_stock: number | null
          units_sold_30d: number | null
          units_sold_all_time: number | null
          unrealised_margin_cents: number | null
        }
        Relationships: []
      }
      order_economics: {
        Row: {
          charged_total_cents: number | null
          code: string | null
          cost_other_cents: number | null
          cost_purchase_cents: number | null
          cost_refurb_cents: number | null
          cost_total_cents: number | null
          delivery_fee_cents: number | null
          line_count: number | null
          list_total_cents: number | null
          margin_cents: number | null
          order_id: string | null
          retail_total_cents: number | null
          sold_total_cents: number | null
          status: Database["public"]["Enums"]["order_status"] | null
        }
        Relationships: []
      }
      order_line_economics: {
        Row: {
          cost_other_cents: number | null
          cost_purchase_cents: number | null
          cost_refurb_cents: number | null
          cost_total_cents: number | null
          item_id: string | null
          line_id: string | null
          list_price_cents: number | null
          order_id: string | null
          position: number | null
          retail_price_cents: number | null
          sku: string | null
          sold_price_cents: number | null
          status: Database["public"]["Enums"]["item_status"] | null
          title: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_economics"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      public_categories: {
        Row: {
          blurb: string | null
          division_name: string | null
          division_position: number | null
          division_slug: string | null
          icon: string | null
          id: string | null
          item_count: number | null
          name: string | null
          position: number | null
          slug: string | null
        }
        Relationships: []
      }
      public_item_media: {
        Row: {
          alt_text: string | null
          duration_seconds: number | null
          external_url: string | null
          height: number | null
          id: string | null
          item_id: string | null
          kind: Database["public"]["Enums"]["media_kind"] | null
          position: number | null
          storage_path: string | null
          width: number | null
        }
        Relationships: [
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_media_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_register_entries: {
        Row: {
          balance_cents: number | null
          brand: string | null
          buyer_name: string | null
          buyer_phone: string | null
          condition: string | null
          description: string | null
          disposal_details: string | null
          disposal_recipient: Json | null
          disposal_staff: string | null
          disposed_at: string | null
          has_identity_copy: boolean | null
          has_signed_form: boolean | null
          identifying_features: string | null
          identity_check: string | null
          line_id: string | null
          line_price_cents: number | null
          model: string | null
          paid_cents: number | null
          paper_item_number: string | null
          paper_reference: string | null
          price_cents: number | null
          purchase_id: string | null
          purchase_number: string | null
          purchased_at: string | null
          quantity: number | null
          sale_reference: string | null
          seller_snapshot: Json | null
          sold_at: string | null
          staff_name: string | null
          stock_code: string | null
          stock_status: Database["public"]["Enums"]["item_status"] | null
          unit_code: string | null
          unit_id: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      purchase_unit_register: {
        Row: {
          buyer_name: string | null
          buyer_phone: string | null
          disposal_details: string | null
          disposal_recipient: Json | null
          disposal_staff: string | null
          disposed_at: string | null
          item_deleted_at: string | null
          line_id: string | null
          purchase_id: string | null
          released_at: string | null
          retired_at: string | null
          sale_price_cents: number | null
          sale_reference: string | null
          sold_at: string | null
          stock_status: Database["public"]["Enums"]["item_status"] | null
          unit_code: string | null
          unit_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "purchase_units_line_id_purchase_id_fkey"
            columns: ["line_id", "purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_lines"
            referencedColumns: ["id", "purchase_id"]
          },
        ]
      }
      public_items: {
        Row: {
          availability: string | null
          available_quantity: number | null
          brand: string | null
          capacity: string | null
          category_name: string | null
          category_slug: string | null
          condition_grade: Database["public"]["Enums"]["condition_grade"] | null
          depth_mm: number | null
          description: string | null
          division_name: string | null
          division_slug: string | null
          featured: boolean | null
          height_mm: number | null
          id: string | null
          list_price_cents: number | null
          model: string | null
          power: string | null
          primary_image_path: string | null
          primary_image_url: string | null
          published_at: string | null
          retail_price_cents: number | null
          sale_price_cents: number | null
          sku: string | null
          slug: string | null
          sold: boolean | null
          sold_at: string | null
          specs: Json | null
          status: Database["public"]["Enums"]["item_status"] | null
          subcategory_name: string | null
          subcategory_slug: string | null
          tag_slugs: string[] | null
          title: string | null
          weight_kg: number | null
          width_mm: number | null
          workshop_notes: string[] | null
        }
        Relationships: []
      }
      unit_costs: {
        Row: {
          auction: number | null
          delivery: number | null
          id: string | null
          item_id: string | null
          labour: number | null
          labour_hours: number | null
          other: number | null
          parts: number | null
          premium: number | null
          total: number | null
          workshop: number | null
        }
        Relationships: [
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_analytics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "item_economics"
            referencedColumns: ["item_id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_units_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_items"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      archive_purchase_document: {
        Args: { p_document_id: string; p_purchase_id: string; p_reason: string }
        Returns: undefined
      }
      can_access_purchases: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      find_purchase_sellers: {
        Args: { p_query: string }
        Returns: {
          document_end: string
          document_type: string
          full_name: string
          id: string
          phone_end: string
        }[]
      }
      find_purchases: {
        Args: {
          p_from?: string
          p_limit?: number
          p_offset?: number
          p_query: string
          p_to?: string
        }
        Returns: {
          balance_cents: number
          id: string
          is_void: boolean
          paid_cents: number
          paper_reference: string
          price_cents: number
          purchase_number: string
          purchased_at: string
          seller_name: string
        }[]
      }
      finish_purchase_document: {
        Args: { p_document_id: string; p_purchase_id: string }
        Returns: undefined
      }
      issue_visit_purchase_form: {
        Args: { p_payment_ids: string[]; p_purchase_id: string }
        Returns: string
      }
      issue_purchase_form: { Args: { p_purchase_id: string }; Returns: string }
      log_purchase_download: {
        Args: { p_action: string; p_entity_id?: string; p_purchase_id?: string }
        Returns: undefined
      }
      purchase_archive_manifest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      record_purchase_disposal: {
        Args: {
          p_at: string
          p_details: string
          p_line_id: string
          p_purchase_id: string
          p_recipient: Json
          p_unit_id: string
        }
        Returns: undefined
      }
      record_purchase_payment: {
        Args: { p_data: Json; p_purchase_id: string; p_request_id: string }
        Returns: string
      }
      remove_purchase_line: {
        Args: { p_line_id: string; p_purchase_id: string; p_reason: string }
        Returns: undefined
      }
      reserve_purchase_document: {
        Args: { p_data: Json; p_purchase_id: string; p_request_id: string }
        Returns: {
          archived_reason: string | null
          category: string
          content_type: string
          created_at: string
          file_name: string
          id: string
          line_id: string | null
          object_key: string
          purchase_id: string
          ready_at: string | null
          size_bytes: number
          uploaded_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "purchase_documents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reverse_purchase_payment: {
        Args: { p_payment_id: string; p_purchase_id: string; p_reason: string }
        Returns: undefined
      }
      save_purchase: {
        Args: { p_data: Json; p_edit: boolean; p_request_id: string }
        Returns: string
      }
      save_purchase_line: {
        Args: { p_data: Json; p_purchase_id: string; p_request_id: string }
        Returns: string
      }
      set_purchase_access: {
        Args: { p_allow: boolean; p_user_id: string }
        Returns: undefined
      }
      void_purchase: {
        Args: { p_purchase_id: string; p_reason: string }
        Returns: undefined
      }
      add_quote_units: {
        Args: { p_quote_id: string; p_quantity: number; p_code?: string; p_item_id?: string }
        Returns: string[]
      }
      assign_consignment_units: {
        Args: { p_item_id: string; p_batch_id: string; p_unit_ids: string[] }
        Returns: undefined
      }
      change_quote_line: {
        Args: { p_quote_id: string; p_line_id: string; p_cents: number | null }
        Returns: undefined
      }
      consignment_statement: {
        Args: { p_supplier_id: string }
        Returns: Json
      }
      convert_quote: {
        Args: { p_quote_id: string }
        Returns: string
      }
      discard_quote: {
        Args: { p_quote_id: string }
        Returns: undefined
      }
      issue_quote: {
        Args: { p_quote_id: string; p_issuer: Json }
        Returns: undefined
      }
      open_quote: {
        Args: never
        Returns: string
      }
      record_consignment_expense: {
        Args: { p_request_id: string; p_batch_id: string; p_kind: string; p_paid_by: string; p_cents: number; p_date: string; p_memo: string; p_unit_ids: string[] }
        Returns: undefined
      }
      record_consignment_payout: {
        Args: { p_request_id: string; p_supplier_id: string; p_cents: number; p_date: string; p_method: string; p_reference: string }
        Returns: undefined
      }
      return_consignment_unit: {
        Args: { p_unit_id: string }
        Returns: string
      }
      set_lead_interest_tags: {
        Args: { p_interest_id: string; p_tag_ids: string[] }
        Returns: undefined
      }
      correct_order_prices: {
        Args: { p_changes: Json; p_expected_received: number; p_expected_total: number; p_order_id: string }
        Returns: undefined
      }
      set_order_line_price: {
        Args: { p_order_id: string; p_line_id: string; p_cents: number | null }
        Returns: undefined
      }
      set_order_private_notes: {
        Args: { p_order_id: string; p_notes: string }
        Returns: undefined
      }
      set_quote_customer: {
        Args: { p_quote_id: string; p_lead_id: string | null }
        Returns: undefined
      }
      add_catalogue_tag: {
        Args: { p_category_id: string; p_name: string }
        Returns: {
          active: boolean
          category_ids: string[]
          id: string
          name: string
          position: number
          slug: string
        }
        SetofOptions: {
          from: "*"
          to: "tags"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      add_order_line: {
        Args: {
          p_code?: string
          p_item_id?: string
          p_order_id: string
          p_quantity?: number
        }
        Returns: Json
      }
      append_order_units: {
        Args: {
          p_code?: string
          p_expected_count: number
          p_expected_received: number
          p_expected_total: number
          p_item_id?: string
          p_order_id: string
          p_quantity: number
          p_unit_price: number
        }
        Returns: Json
      }
      capture_lead: {
        Args: {
          p_budget_max_cents?: number
          p_category_slug?: string
          p_email: string
          p_email_consent?: boolean
          p_from_product?: boolean
          p_item_slug?: string
          p_message?: string
          p_name?: string
          p_phone?: string
          p_whatsapp_consent?: boolean
        }
        Returns: undefined
      }
      choose_purchase_option: {
        Args: { p_option: string; p_order_id: string }
        Returns: undefined
      }
      claim_access_request: {
        Args: { p_email: string; p_ip_hash?: string }
        Returns: {
          outcome: string
          request_id: string
        }[]
      }
      confirm_hire_paid: {
        Args: {
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_reference?: string
        }
        Returns: Json
      }
      confirm_order_paid: {
        Args: {
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_reference?: string
          p_sold_total_cents: number
        }
        Returns: Json
      }
      delivery_fee_cents: { Args: { p_km: number }; Returns: number }
      hire_daily_rate_cents: { Args: { p_list_cents: number }; Returns: number }
      hire_fee_cents: {
        Args: { p_days: number; p_list_cents: number }
        Returns: number
      }
      issue_invoice: {
        Args: { p_issuer: Json; p_kind: string; p_order_id: string }
        Returns: Json
      }
      leads_wanting_item: {
        Args: { p_item_id: string }
        Returns: {
          can_email: boolean
          description: string
          email: string
          full_name: string
          interest_id: string
          lead_id: string
          phone: string
          score: number
        }[]
      }
      match_item_to_leads: { Args: { p_item_id: string }; Returns: number }
      record_item_cost: {
        Args: {
          p_amount_cents: number
          p_incurred_on?: string
          p_item_id: string
          p_kind: Database["public"]["Enums"]["cost_kind"]
          p_labour_hours?: number
          p_note?: string
        }
        Returns: undefined
      }
      record_order_receipt: {
        Args: {
          p_amount: number
          p_date: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_reference: string
          p_refund?: boolean
          p_request_id: string
        }
        Returns: Json
      }
      release_sale_unit: {
        Args: {
          p_expected_count: number
          p_expected_price: number
          p_expected_received: number
          p_expected_total: number
          p_line_id: string
          p_order_id: string
        }
        Returns: Json
      }
      remove_order_line: {
        Args: { p_item_id: string; p_line_id?: string; p_order_id: string }
        Returns: Json
      }
      reopen_order: { Args: { p_order_id: string }; Returns: Json }
      return_hire: { Args: { p_order_id: string }; Returns: Json }
      run_stock_match: { Args: never; Returns: number }
      save_sale_plan: {
        Args: {
          p_day?: number
          p_deposit?: number
          p_due?: string
          p_months?: number
          p_order_id: string
          p_plan: string
          p_start?: string
          p_total?: number
        }
        Returns: undefined
      }
      search_everything: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          badge: string
          id: string
          kind: string
          rank: number
          subtitle: string
          title: string
        }[]
      }
      search_sellable_items: {
        Args: { p_limit?: number; p_order_id?: string; p_query: string }
        Returns: {
          available_quantity: number
          id: string
          list_price_cents: number
          on_order: string
          rank: number
          retail_price_cents: number
          sku: string
          status: string
          subtitle: string
          title: string
        }[]
      }
      set_item_cost: {
        Args: {
          p_amount_cents: number
          p_item_id: string
          p_kind: Database["public"]["Enums"]["cost_kind"]
        }
        Returns: undefined
      }
      set_order_installation: {
        Args: { p_accepted?: boolean; p_order_id: string; p_quote?: number }
        Returns: undefined
      }
      settle_access_request: {
        Args: { p_request_id: string; p_succeeded: boolean }
        Returns: undefined
      }
      stock_matching_interest: {
        Args: { p_interest_id: string }
        Returns: {
          already_told: boolean
          brand: string
          condition_grade: Database["public"]["Enums"]["condition_grade"]
          item_id: string
          list_price_cents: number
          score: number
          slug: string
          title: string
        }[]
      }
      unsubscribe: { Args: { p_token: string }; Returns: boolean }
      void_order: {
        Args: { p_order_id: string; p_reason: string }
        Returns: Json
      }
    }
    Enums: {
      activity_action:
        | "created"
        | "updated"
        | "status_changed"
        | "published"
        | "unpublished"
        | "price_changed"
        | "deleted"
      app_role: "staff" | "manager" | "owner"
      campaign_state: "draft" | "sending" | "sent" | "failed"
      condition_grade: "N" | "A" | "B" | "C"
      cost_kind:
        | "auction"
        | "workshop"
        | "buyers_premium"
        | "transport"
        | "parts"
        | "labour"
        | "other"
      item_status:
        | "intake"
        | "refurbishing"
        | "ready"
        | "listed"
        | "reserved"
        | "sold"
        | "handed_over"
      lead_event_kind:
        | "note"
        | "enquiry"
        | "call"
        | "visit"
        | "email_sent"
        | "whatsapp_sent"
        | "match_sent"
        | "purchased"
        | "consent_given"
        | "unsubscribed"
      lead_source:
        | "walk_in"
        | "phone"
        | "whatsapp"
        | "website_product"
        | "website_general"
        | "referral"
        | "auction"
        | "import"
        | "marketplace"
        | "social_media"
        | "google"
        | "website"
      lead_status: "new" | "working" | "customer" | "dormant"
      media_kind: "photo" | "video"
      order_status: "draft" | "paid" | "void"
      outreach_channel: "email" | "whatsapp"
      outreach_state: "queued" | "sent" | "skipped" | "failed"
      payment_method: "card_machine" | "bank_transfer" | "payjustnow" | "cash"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      activity_action: [
        "created",
        "updated",
        "status_changed",
        "published",
        "unpublished",
        "price_changed",
        "deleted",
      ],
      app_role: ["staff", "manager", "owner"],
      campaign_state: ["draft", "sending", "sent", "failed"],
      condition_grade: ["N", "A", "B", "C"],
      cost_kind: [
        "auction",
        "workshop",
        "buyers_premium",
        "transport",
        "parts",
        "labour",
        "other",
      ],
      item_status: [
        "intake",
        "refurbishing",
        "ready",
        "listed",
        "reserved",
        "sold",
        "handed_over",
      ],
      lead_event_kind: [
        "note",
        "enquiry",
        "call",
        "visit",
        "email_sent",
        "whatsapp_sent",
        "match_sent",
        "purchased",
        "consent_given",
        "unsubscribed",
      ],
      lead_source: [
        "walk_in",
        "phone",
        "whatsapp",
        "website_product",
        "website_general",
        "referral",
        "auction",
        "import",
        "marketplace",
        "social_media",
        "google",
        "website",
      ],
      lead_status: ["new", "working", "customer", "dormant"],
      media_kind: ["photo", "video"],
      order_status: ["draft", "paid", "void"],
      outreach_channel: ["email", "whatsapp"],
      outreach_state: ["queued", "sent", "skipped", "failed"],
      payment_method: ["card_machine", "bank_transfer", "payjustnow", "cash"],
    },
  },
} as const
