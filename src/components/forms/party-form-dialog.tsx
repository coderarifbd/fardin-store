"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  createCustomerAction,
  createSupplierAction,
  updateCustomerAction,
  updateSupplierAction,
} from "@/actions/party";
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
import type { PartyListItem } from "@/lib/services/party";
import {
  createPartySchema,
  type CreatePartyInput,
} from "@/lib/validations/party";

interface PartyFormDialogProps {
  partyType: "SUPPLIER" | "CUSTOMER";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: PartyListItem | null;
  canSetOpeningBalance: boolean;
}

export function PartyFormDialog({
  partyType,
  open,
  onOpenChange,
  party,
  canSetOpeningBalance,
}: PartyFormDialogProps) {
  const isSupplier = partyType === "SUPPLIER";
  const label = isSupplier ? "সাপ্লায়ার" : "কাস্টমার";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {party ? `${label} তথ্য সম্পাদনা` : `নতুন ${label} যোগ করুন`}
          </DialogTitle>
          <DialogDescription>
            {party
              ? `${label}-এর নাম, ফোন নম্বর ও ঠিকানা পরিবর্তন করুন।`
              : `নতুন ${label} তৈরি করতে প্রয়োজনীয় তথ্য দিন।`}
          </DialogDescription>
        </DialogHeader>

        {open && (
          <PartyFormInner
            key={party?.id ?? "new"}
            partyType={partyType}
            party={party}
            canSetOpeningBalance={canSetOpeningBalance}
            onSuccess={() => onOpenChange(false)}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PartyFormInner({
  partyType,
  party,
  canSetOpeningBalance,
  onSuccess,
  onCancel,
}: {
  partyType: "SUPPLIER" | "CUSTOMER";
  party: PartyListItem | null;
  canSetOpeningBalance: boolean;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isSupplier = partyType === "SUPPLIER";
  const label = isSupplier ? "সাপ্লায়ার" : "কাস্টমার";

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreatePartyInput>({
    resolver: zodResolver(createPartySchema),
    defaultValues: {
      name: party?.name ?? "",
      phone: party?.phone ?? "",
      address: party?.address ?? "",
      openingBalance: party ? undefined : "",
    },
  });

  const onSubmit = (values: CreatePartyInput) => {
    startTransition(async () => {
      const result = party
        ? isSupplier
          ? await updateSupplierAction({
              id: party.id,
              name: values.name,
              phone: values.phone,
              address: values.address,
            })
          : await updateCustomerAction({
              id: party.id,
              name: values.name,
              phone: values.phone,
              address: values.address,
            })
        : isSupplier
          ? await createSupplierAction(values)
          : await createCustomerAction(
              canSetOpeningBalance
                ? values
                : { ...values, openingBalance: "0" },
            );

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(
        party
          ? `${label} তথ্য সফলভাবে আপডেট হয়েছে`
          : `নতুন ${label} সফলভাবে যোগ হয়েছে`,
      );
      onSuccess();
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="party-name">নাম *</Label>
        <Input
          id="party-name"
          placeholder={
            isSupplier ? "যেমন: মেসার্স আল-মদিনা ইলেকট্রিক" : "যেমন: করিম ইলেকট্রিশিয়ান"
          }
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="party-phone">ফোন নম্বর</Label>
        <Input
          id="party-phone"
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

      <div className="space-y-1.5">
        <Label htmlFor="party-address">ঠিকানা (ঐচ্ছিক)</Label>
        <Input
          id="party-address"
          placeholder="যেমন: মিরপুর-১০, ঢাকা"
          disabled={isPending}
          {...register("address")}
        />
        {errors.address && (
          <p className="text-xs text-destructive">{errors.address.message}</p>
        )}
      </div>

      {!party && canSetOpeningBalance && (
        <div className="space-y-1.5">
          <Label htmlFor="party-opening">শুরুর বাকি (৳)</Label>
          <Input
            id="party-opening"
            inputMode="decimal"
            placeholder="0.00"
            disabled={isPending}
            {...register("openingBalance")}
          />
          <p className="text-xs text-muted-foreground">
            পূর্বের বকেয়া থাকলে লিখুন; লেজারে &quot;শুরুর বাকি&quot; হিসেবে দেখানো হবে।
          </p>
          {errors.openingBalance && (
            <p className="text-xs text-destructive">
              {errors.openingBalance.message}
            </p>
          )}
        </div>
      )}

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
          ) : party ? (
            "সংরক্ষণ করুন"
          ) : (
            "যোগ করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
