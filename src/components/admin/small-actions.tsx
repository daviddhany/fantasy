"use client";


import { useT } from "@/lib/i18n/client";
import { adminClearChipAction, deleteTeamAction, adminRemovePhotoAction, moderatePhotoAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/use-action";

// Thin client wrappers so server pages only pass serialisable props (ids), never closures.

export function ClearChipButton({ teamId }: { teamId: string }) {
  const t = useT();
  return (
    <ActionButton size="sm" variant="ghost" confirmText={t("إلغاء الشيب هيرجّع أي تغييرات مؤقتة. متأكد؟")} action={() => adminClearChipAction(teamId)}>
      {t("إلغاء")}
    </ActionButton>
  );
}

export function DeleteTeamButton({ teamId, name }: { teamId: string; name: string }) {
  const t = useT();
  return (
    <ActionButton size="sm" variant="danger" confirmText={t("مسح فريق {name}؟ هتتمسح تشكيلته وتحويلاته ونقطه كلها، والطفل يقدر يعمل فريق جديد.", { name })} action={() => deleteTeamAction(teamId)}>
      {t("مسح الفريق")}
    </ActionButton>
  );
}

export function ModerateButtons({ childId }: { childId: string }) {
  const t = useT();
  return (
    <>
      <ActionButton size="sm" variant="green" action={() => moderatePhotoAction(childId, true)}>
        {t("وافق")}
      </ActionButton>
      <ActionButton size="sm" variant="danger" action={() => moderatePhotoAction(childId, false)}>
        {t("ارفض")}
      </ActionButton>
    </>
  );
}

export function RemovePhotoButton({ childId, name }: { childId: string; name: string }) {
  const t = useT();
  return (
    <ActionButton size="sm" variant="ghost" confirmText={t("مسح صورة {name}؟", { name })} action={() => adminRemovePhotoAction(childId)}>
      {t("مسح")}
    </ActionButton>
  );
}

