"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { quickCreateCustomerAction } from "@/actions/party";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  quickCustomerSchema,
  type QuickCustomerInput,
} from "@/lib/validations/party";

export interface QuickCustomerCreated {
  id: string;
  name: string;
  phone: string;
}

interface QuickCustomerProps {
  onCreated?: (customer: QuickCustomerCreated) => void;
  triggerLabel?: string;
}

export function QuickCustomer({
  onCreated,
  triggerLabel = "দ্রুত কাস্টমার যোগ",
}: QuickCustomerProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <UserPlus className="mr-1.5 size-4" />
        {triggerLabel}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>নতুন কাস্টমার যোগ করুন</DialogTitle>
            <DialogDescription>
              শুধু নাম ও ফোন নম্বর দিয়ে দ্রুত কাস্টমার তৈরি করুন।
            </DialogDescription>
          </DialogHeader>
          {open && (
            <QuickCustomerForm
              onSuccess={(customer) => {
                setOpen(false);
                onCreated?.(customer);
              }}
              onCancel={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function QuickCustomerForm({
  onSuccess,
  onCancel,
}: {
  onSuccess: (customer: QuickCustomerCreated) => void;
  onCancel: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<QuickCustomerInput>({
    resolver: zodResolver(quickCustomerSchema),
    defaultValues: {
      name: "",
      phone: "",
    },
  });

  const onSubmit = (values: QuickCustomerInput) => {
    startTransition(async () => {
      const result = await quickCreateCustomerAction(values);
      if (result.error || !result.customer) {
        toast.error(result.error ?? "কাস্টমার তৈরি করা যায়নি");
        return;
      }
      toast.success("কাস্টমার সফলভাবে যোগ হয়েছে");
      onSuccess(result.customer);
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="quick-customer-name">নাম *</Label>
        <Input
          id="quick-customer-name"
          placeholder="কাস্টমারের নাম"
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="quick-customer-phone">ফোন নম্বর *</Label>
        <Input
          id="quick-customer-phone"
          type="tel"
          inputMode="tel"
          placeholder="01XXXXXXXXX"
          disabled={isPending}
          {...register("phone")}
        />
        {errors.phone && (
          <p className="text-xs text-destructive">{errors.phone.message}</p>
        )}
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isPending}
        >
          বাতিল
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              সংরক্ষণ হচ্ছে...
            </>
          ) : (
            "যোগ করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
