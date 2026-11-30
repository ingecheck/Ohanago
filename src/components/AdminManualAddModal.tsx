import React, { useState, useEffect } from 'react';
import {
  X,
  UserPlus,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MapPin,
  Upload,
  Camera,
  Copy,
  Check,
  Percent,
  PackageCheck,
} from 'lucide-react';
import {
  RunnerRegistration,
  DocumentType,
  Gender,
  PaymentStatus,
} from '../types/race';
import { getStoredRegistrations, saveRegistrations } from '../data/initialRegistrations';
import {
  fetchRegistrationsFirestore,
  mergeRegistrationsLists,
  reserveNextSantaRunNumber,
  saveRegistrationFirestore,
  isRiojaRunner,
  isTarapotoRunner,
  OFFICIAL_PROMO_CODE,
  isValidPromoCode,
} from '../utils/checkinManager';
import {
  syncRunnerMediaViaAppsScript,
  readImageFileHighQuality,
} from '../services/googleDriveService';
import { trackEvent } from '../utils/analytics';

interface AdminManualAddModalProps {
  defaultEdition: 'santa-run-2026' | 'santa-run-rioja-2026';
  existingRegistrations: RunnerRegistration[];
  onClose: () => void;
  onRunnerCreated: (newRunner: RunnerRegistration) => void;
}

export const AdminManualAddModal: React.FC<AdminManualAddModalProps> = ({
  defaultEdition,
  existingRegistrations,
  onClose,
  onRunnerCreated,
}) => {
  const [edition, setEdition] = useState<'santa-run-2026' | 'santa-run-rioja-2026'>(
    defaultEdition
  );
  const [raceCategory, setRaceCategory] = useState<'Kids 2K' | 'Libre 5K'>('Libre 5K');

  // Datos personales
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [documentType, setDocumentType] = useState<DocumentType>('DNI');
  const [documentNumber, setDocumentNumber] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [age, setAge] = useState('25');
  const [gender, setGender] = useState<Gender>('Masculino');
  const [email, setEmail] = useState('');
  const [tShirtSize, setTShirtSize] = useState<'XS' | 'S' | 'M' | 'L' | 'XL'>('M');

  // Pago, promoción y responsabilidad del organizador
  const [promoCode, setPromoCode] = useState('');
  const [manualDiscountToggle, setManualDiscountToggle] = useState(false);
  const [halloweenDniDetected, setHalloweenDniDetected] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Verificado');
  const [kitAlreadyDelivered, setKitAlreadyDelivered] = useState(false);
  const [organizerResponsibilityAccepted, setOrganizerResponsibilityAccepted] = useState(true);

  // Archivos opcionales (solo van a Google Drive, jamás a Firestore)
  const [voucherPreview, setVoucherPreview] = useState<string | null>(null);
  const [voucherFileName, setVoucherFileName] = useState('');
  const [personalPhotoPreview, setPersonalPhotoPreview] = useState<string | null>(null);
  const [personalPhotoFileName, setPersonalPhotoFileName] = useState('');

  // Estados de envío / resultado
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState('Registrando atleta...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdRunner, setCreatedRunner] = useState<RunnerRegistration | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const isRioja = edition === 'santa-run-rioja-2026';
  const normalizedPromo = promoCode.trim().toUpperCase();
  const hasValidPromo = isValidPromoCode(normalizedPromo);
  const hasInvalidPromo = normalizedPromo.length > 0 && !hasValidPromo;

  // Detect previous Halloween participation by DNI automatically
  useEffect(() => {
    const cleanDni = documentNumber.trim().replace(/\D/g, '');
    if (cleanDni.length >= 8) {
      const all = mergeRegistrationsLists(getStoredRegistrations(), existingRegistrations);
      const foundPrev = all.some(
        (r) =>
          !isRiojaRunner(r) &&
          !isTarapotoRunner(r) &&
          String(r.documentNumber || '').replace(/\D/g, '') === cleanDni
      );
      setHalloweenDniDetected(foundPrev);
    } else {
      setHalloweenDniDetected(false);
    }
  }, [documentNumber, existingRegistrations]);

  // Duplicate DNI check in same venue (informational warning)
  const duplicateInSameVenue = (() => {
    const cleanDni = documentNumber.trim().replace(/\D/g, '');
    if (cleanDni.length < 6) return null;
    return (
      existingRegistrations.find((r) => {
        const sameVenue = isRioja ? isRiojaRunner(r) : isTarapotoRunner(r);
        return sameVenue && String(r.documentNumber || '').replace(/\D/g, '') === cleanDni;
      }) || null
    );
  })();

  const hasTarapotoDiscount = !isRioja && (hasValidPromo || halloweenDniDetected || manualDiscountToggle);
  const calculatedAmount = isRioja
    ? raceCategory === 'Kids 2K'
      ? 25.0
      : 35.0
    : hasTarapotoDiscount
      ? 59.5
      : 70.0;

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'voucher' | 'photo'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileHighQuality(file);
      if (kind === 'voucher') {
        setVoucherPreview(dataUrl);
        setVoucherFileName(file.name);
      } else {
        setPersonalPhotoPreview(dataUrl);
        setPersonalPhotoFileName(file.name);
      }
    } catch {
      setErrorMessage('No se pudo leer la imagen seleccionada. Intenta con otro archivo.');
    }
  };

  const resetForAnother = () => {
    setCreatedRunner(null);
    setFirstName('');
    setLastName('');
    setDocumentNumber('');
    setWhatsapp('');
    setAge(isRioja && raceCategory === 'Kids 2K' ? '10' : '25');
    setEmail('');
    setPromoCode('');
    setManualDiscountToggle(false);
    setHalloweenDniDetected(false);
    setPaymentStatus('Verificado');
    setKitAlreadyDelivered(false);
    setVoucherPreview(null);
    setVoucherFileName('');
    setPersonalPhotoPreview(null);
    setPersonalPhotoFileName('');
    setErrorMessage(null);
    setCopiedSummary(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!firstName.trim() || !lastName.trim()) {
      setErrorMessage('Ingresa los nombres y apellidos completos del atleta.');
      return;
    }
    if (!documentNumber.trim() || documentNumber.trim().length < 6) {
      setErrorMessage('Ingresa un número de documento válido (mínimo 6 caracteres).');
      return;
    }
    if (!whatsapp.trim() || whatsapp.replace(/\D/g, '').length < 9) {
      setErrorMessage('Ingresa un número de WhatsApp válido de 9 dígitos.');
      return;
    }
    if (!organizerResponsibilityAccepted) {
      setErrorMessage('Debes confirmar la responsabilidad del organizador para registrar al atleta.');
      return;
    }

    setIsSubmitting(true);
    setSubmitStage(
      isRioja
        ? 'Reservando dorsal oficial en Santa Run Rioja...'
        : 'Reservando dorsal oficial en Santa Run Tarapoto...'
    );

    try {
      const now = new Date().toISOString();
      const localStored = getStoredRegistrations();
      let cloudStored: RunnerRegistration[] = [];
      try {
        cloudStored = await Promise.race([
          fetchRegistrationsFirestore(),
          new Promise<RunnerRegistration[]>((resolve) => setTimeout(() => resolve([]), 4000)),
        ]);
      } catch {}

      const mergedKnown = mergeRegistrationsLists(
        mergeRegistrationsLists(localStored, existingRegistrations),
        cloudStored
      );

      // Reserva atómica secuencial por sede (nunca duplica dorsal ni ID)
      const nextNum = await reserveNextSantaRunNumber(mergedKnown, edition);
      const uniqueId = isRioja
        ? `SRR-2026-${String(nextNum).padStart(4, '0')}`
        : `SR-2026-${String(nextNum).padStart(4, '0')}`;

      const newRunner: RunnerRegistration = {
        id: uniqueId,
        edition,
        ...(isRioja ? { raceCategory } : {}),
        registrationNumber: nextNum,
        bibNumber: nextNum,
        createdAt: now,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        documentType,
        documentNumber: documentNumber.trim(),
        whatsapp: whatsapp.trim(),
        age: Number(age) || (isRioja && raceCategory === 'Kids 2K' ? 10 : 25),
        ...(isRioja ? {} : { tShirtSize }),
        gender,
        email: email.trim(),
        department: 'San Martín',
        city: isRioja ? 'Rioja' : 'Tarapoto',
        district: isRioja ? 'Rioja' : 'Tarapoto',
        runningClub: isRioja ? 'Sacha Runners / Ohana Go' : 'Santa Run Club',
        emergencyContactName: '',
        emergencyContactPhone: '',
        willWearCostume: false,
        paymentMethod: 'Yape',
        promoCode: hasValidPromo ? OFFICIAL_PROMO_CODE : undefined,
        paymentReference: hasValidPromo
          ? OFFICIAL_PROMO_CODE
          : 'Registro Manual Organizador',
        amountPaid: calculatedAmount,
        hasPreviousDiscount: isRioja ? hasValidPromo : hasTarapotoDiscount,
        paymentStatus,
        ...(isRioja ? {} : { turkeyRaffleTicket: `PAVO-${String(nextNum).padStart(4, '0')}` }),
        disclaimerAccepted: true,
        modality: 'Presencial',
        confirmedAtStart: kitAlreadyDelivered,
        ...(kitAlreadyDelivered ? { startCheckinTime: now, kitClaimed: true } : {}),
        finishedAtMeta: false,
        medalDelivered: false,
      };

      // 1. Subida opcional de fotos/vouchers EXCLUSIVAMENTE a Google Drive (0 imágenes en Firestore)
      if (voucherPreview || personalPhotoPreview) {
        setSubmitStage('Subiendo archivos a Google Drive...');
        try {
          const driveFields = await Promise.race([
            syncRunnerMediaViaAppsScript({
              ...newRunner,
              voucherUrl: voucherPreview || undefined,
              paymentProofImage: voucherPreview || undefined,
              personalPhotoUrl: personalPhotoPreview || undefined,
            }),
            new Promise<Record<string, never>>((resolve) => setTimeout(() => resolve({}), 12000)),
          ]);
          if (driveFields && Object.keys(driveFields).length > 0) {
            Object.assign(newRunner, driveFields);
          }
        } catch {}
      }

      // 2. Guardar en Cloud Firestore (fuente de verdad para Mi Espacio y todos los dispositivos)
      setSubmitStage('Guardando inscripción oficial en la nube...');
      await Promise.race([
        saveRegistrationFirestore(newRunner),
        new Promise<void>((resolve) => setTimeout(resolve, 8000)),
      ]);

      // 3. Sincronización opcional con el backend Express (mantiene JSON local y /api/competitor/login al día)
      try {
        const apiController = new AbortController();
        const apiTimeout = setTimeout(() => apiController.abort(), 2500);
        try {
          await fetch('/api/registrations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newRunner),
            signal: apiController.signal,
          });
          if (paymentStatus === 'Verificado' || kitAlreadyDelivered) {
            await fetch('/api/runner/update', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                runnerId: newRunner.id,
                paymentStatus,
                confirmedAtStart: kitAlreadyDelivered,
                ...(kitAlreadyDelivered ? { startCheckinTime: now } : {}),
                promoCode: newRunner.promoCode || '',
                hasPreviousDiscount: newRunner.hasPreviousDiscount,
                amountPaid: newRunner.amountPaid,
              }),
            }).catch(() => {});
          }
        } finally {
          clearTimeout(apiTimeout);
        }
      } catch {}

      // 4. Actualizar lista local y estado del panel
      const updatedList = [newRunner, ...mergedKnown.filter((r) => r.id !== newRunner.id)];
      saveRegistrations(updatedList);

      trackEvent({
        type: 'runner_login',
        runner: newRunner,
        title: 'Registro Manual desde Panel Organizador',
        description: `${newRunner.firstName} ${newRunner.lastName} (${newRunner.id}) registrado por organizador`,
      });

      onRunnerCreated(newRunner);
      setCreatedRunner(newRunner);
    } catch {
      setErrorMessage('Ocurrió un error al registrar al atleta. Intenta nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopySummary = () => {
    if (!createdRunner) return;
    const isCreatedRioja = isRiojaRunner(createdRunner);
    const url = isCreatedRioja
      ? 'https://ohanago.pro/santarunrioja'
      : 'https://ohanago.pro/santaruntarapoto';
    const lines = [
      `🎄 *INSCRIPCIÓN CONFIRMADA — ${isCreatedRioja ? 'SANTA RUN RIOJA 2026' : 'SANTA RUN TARAPOTO 2026'}*`,
      `👤 Atleta: ${createdRunner.firstName} ${createdRunner.lastName}`,
      `🪪 DNI: ${createdRunner.documentNumber}`,
      `🏅 ID / Dorsal Oficial: *${createdRunner.id}* (N° ${String(createdRunner.bibNumber).padStart(4, '0')})`,
      isCreatedRioja
        ? `🏃 Categoría: ${createdRunner.raceCategory || 'Libre 5K'}`
        : `👕 Talla de Polo: ${createdRunner.tShirtSize || 'M'} | 🦃 Ticket Pavo: ${createdRunner.turkeyRaffleTicket || '-'}`,
      `💳 Monto: S/ ${Number(createdRunner.amountPaid || 0).toFixed(2)} (${createdRunner.paymentStatus})`,
      `🎒 Verifica tu dorsal y credencial en *Mi Espacio* ingresando tu DNI en: ${url}`,
    ];
    try {
      navigator.clipboard?.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 3000);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/90 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-neutral-900 border-2 border-red-500/50 rounded-3xl shadow-2xl my-auto max-h-[92vh] overflow-y-auto">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 bg-neutral-900/95 backdrop-blur-md px-5 sm:px-6 py-4 border-b border-neutral-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-600/20 border border-red-500/50 flex items-center justify-center text-red-400 shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bebas text-2xl sm:text-3xl text-white uppercase tracking-wide leading-none">
                Registrar Atleta Manualmente
              </h3>
              <p className="text-[11px] text-neutral-400 font-sans mt-0.5">
                Exclusivo Organizador • Habilita verificación inmediata en Mi Espacio con su DNI
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition cursor-pointer shrink-0"
            title="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6">
          {createdRunner ? (
            /* Success confirmation view */
            <div className="space-y-5 text-center py-2">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/20 border-2 border-emerald-500/60 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-emerald-950/90 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider mb-2">
                  ✓ Guardado en Cloud Firestore
                </span>
                <h4 className="font-bebas text-3xl sm:text-4xl text-white uppercase tracking-wide">
                  ¡Atleta Registrado con Éxito!
                </h4>
                <p className="text-xs text-neutral-300 max-w-md mx-auto mt-1">
                  El participante ya figura en la nómina oficial y puede consultar su dorsal y
                  credencial en <strong>Mi Espacio</strong> usando su DNI{' '}
                  <strong className="text-white font-mono">{createdRunner.documentNumber}</strong>.
                </p>
              </div>

              <div className="bg-black border border-neutral-800 rounded-2xl p-4 text-left grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-500 block">
                    ID / Dorsal Asignado
                  </span>
                  <span className="font-bebas text-2xl text-amber-400 tracking-wider block">
                    {createdRunner.id} (#{String(createdRunner.bibNumber).padStart(4, '0')})
                  </span>
                  {!isRiojaRunner(createdRunner) && createdRunner.turkeyRaffleTicket && (
                    <span className="inline-block mt-1 text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-red-950/90 text-amber-300 border border-red-500/40">
                      🦃 Sorteo Pavo: {createdRunner.turkeyRaffleTicket}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-500 block">
                    Sede Oficial
                  </span>
                  <span className="font-bold text-white">
                    {isRiojaRunner(createdRunner)
                      ? `Santa Run Rioja 2026 (${createdRunner.raceCategory || 'Libre 5K'})`
                      : `Santa Run Tarapoto 2026 (Talla ${createdRunner.tShirtSize || 'M'})`}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-500 block">
                    Participante
                  </span>
                  <span className="font-bold text-white">
                    {createdRunner.firstName} {createdRunner.lastName}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-500 block">
                    Inversión & Estado
                  </span>
                  <span className="font-bold text-emerald-400 font-mono">
                    S/ {Number(createdRunner.amountPaid || 0).toFixed(2)} • {createdRunner.paymentStatus}
                  </span>
                  {createdRunner.promoCode && (
                    <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-violet-950 text-violet-200 border border-violet-500/40 font-mono">
                      PROMO: {createdRunner.promoCode}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-md"
                >
                  {copiedSummary ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {copiedSummary ? '¡Copiado para WhatsApp!' : 'Copiar Resumen para WhatsApp'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={resetForAnother}
                  className="px-4 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white border border-neutral-700 text-xs font-bold flex items-center gap-2 transition cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-red-400" />
                  <span>Agregar Otro Atleta</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bebas text-lg uppercase tracking-wider transition cursor-pointer shadow-md"
                >
                  Listo · Volver al Panel
                </button>
              </div>
            </div>
          ) : (
            /* Manual registration form */
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Venue Selector */}
              <div>
                <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1.5 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-red-400" />
                  <span>1. Selecciona la Sede del Atleta</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEdition('santa-run-2026')}
                    className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
                      !isRioja
                        ? 'bg-red-950/50 border-red-500 text-white shadow-lg shadow-red-950/40'
                        : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bebas text-xl tracking-wide uppercase">
                        Santa Run Tarapoto 2026
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-red-600/20 text-red-300 border border-red-500/40 font-bold">
                        6K
                      </span>
                    </div>
                    <span className="text-[11px] text-neutral-400 block mt-0.5">
                      Master Ulala • Polo oficial + Sorteo Pavo • S/ 70 (S/ 59.50 c/desc.)
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEdition('santa-run-rioja-2026')}
                    className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
                      isRioja
                        ? 'bg-emerald-950/50 border-emerald-500 text-white shadow-lg shadow-emerald-950/40'
                        : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bebas text-xl tracking-wide uppercase">
                        Santa Run Rioja 2026
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-600/20 text-emerald-300 border border-emerald-500/40 font-bold">
                        2K / 5K
                      </span>
                    </div>
                    <span className="text-[11px] text-neutral-400 block mt-0.5">
                      Sacha Runners • Kids 2K (S/ 25) y Libre 5K (S/ 35)
                    </span>
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-red-950/80 border border-red-500 text-red-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Rioja Category Selector */}
              {isRioja && (
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1.5">
                    Categoría Santa Run Rioja *
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['Kids 2K', 'Libre 5K'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setRaceCategory(cat);
                          if (cat === 'Kids 2K' && Number(age) > 14) setAge('10');
                          if (cat === 'Libre 5K' && Number(age) < 13) setAge('25');
                        }}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          raceCategory === cat
                            ? 'bg-emerald-950/60 border-emerald-400 text-white'
                            : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white'
                        }`}
                      >
                        <div className="font-bebas text-xl uppercase leading-none">{cat}</div>
                        <div className="text-xs font-mono text-amber-400 font-bold mt-1">
                          S/ {cat === 'Kids 2K' ? '25.00' : '35.00'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Personal Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Nombres *
                  </label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Ej: Carlos Eduardo"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Apellidos *
                  </label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Ej: Paredes Ríos"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Tipo Doc.
                  </label>
                  <select
                    value={documentType}
                    onChange={(e) => setDocumentType(e.target.value as DocumentType)}
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2.5 text-white text-sm focus:outline-none focus:border-red-500"
                  >
                    <option value="DNI">DNI</option>
                    <option value="CE">CE</option>
                    <option value="Pasaporte">Pasaporte</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Número de Documento (para Mi Espacio) *
                  </label>
                  <input
                    type="text"
                    required
                    value={documentNumber}
                    onChange={(e) => setDocumentNumber(e.target.value)}
                    placeholder="Ej: 71234567"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-red-500"
                  />
                  {duplicateInSameVenue && (
                    <span className="text-[11px] text-amber-300 mt-1 block font-sans">
                      ⚠ Atención: El DNI {documentNumber.trim()} ya tiene un registro en esta sede (
                      {duplicateInSameVenue.id} — {duplicateInSameVenue.firstName}{' '}
                      {duplicateInSameVenue.lastName}).
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    WhatsApp *
                  </label>
                  <input
                    type="tel"
                    required
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="987654321"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Edad
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={99}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Género
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender)}
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2.5 text-white text-sm focus:outline-none focus:border-red-500"
                  >
                    <option value="Masculino">Masculino</option>
                    <option value="Femenino">Femenino</option>
                    <option value="Mixto">Otro / Prefiero no decir</option>
                  </select>
                </div>
              </div>

              {/* Venue-specific & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!isRioja ? (
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                      Talla de Polo Oficial *
                    </label>
                    <select
                      value={tShirtSize}
                      onChange={(e) =>
                        setTShirtSize(e.target.value as 'XS' | 'S' | 'M' | 'L' | 'XL')
                      }
                      className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2.5 text-white font-bold text-sm focus:outline-none focus:border-red-500"
                    >
                      <option value="XS">XS</option>
                      <option value="S">S</option>
                      <option value="M">M</option>
                      <option value="L">L</option>
                      <option value="XL">XL</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1 flex items-center justify-between">
                      <span>Código Promocional (Opcional)</span>
                      <span className="text-[10px] font-mono text-amber-400 normal-case">
                        Código oficial: {OFFICIAL_PROMO_CODE}
                      </span>
                    </label>
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      placeholder={OFFICIAL_PROMO_CODE}
                      className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white font-mono uppercase text-sm focus:outline-none focus:border-emerald-500"
                    />
                    {hasInvalidPromo && (
                      <span className="text-[10px] text-red-400 font-mono mt-0.5 block">
                        Código no válido (usa {OFFICIAL_PROMO_CODE}).
                      </span>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Correo Electrónico (Opcional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>

              {/* Tarapoto Promo & Discount Control */}
              {!isRioja && (
                <div className="p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                    <div>
                      <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1 flex items-center justify-between">
                        <span>Código Promocional</span>
                        <span className="text-[10px] font-mono text-amber-400 normal-case">
                          Válido: {OFFICIAL_PROMO_CODE}
                        </span>
                      </label>
                      <input
                        type="text"
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                        placeholder={OFFICIAL_PROMO_CODE}
                        className={`w-full bg-black border rounded-xl px-3.5 py-2 text-white font-mono uppercase text-sm focus:outline-none ${
                          hasValidPromo
                            ? 'border-emerald-400'
                            : hasInvalidPromo
                              ? 'border-red-500'
                              : 'border-neutral-700 focus:border-red-500'
                        }`}
                      />
                      {hasValidPromo && (
                        <span className="text-[10px] text-emerald-400 font-mono mt-1 block">
                          ✓ {OFFICIAL_PROMO_CODE} aplicado → S/ 59.50
                        </span>
                      )}
                      {hasInvalidPromo && (
                        <span className="text-[10px] text-red-400 font-mono mt-1 block">
                          Solo {OFFICIAL_PROMO_CODE} aplica el descuento.
                        </span>
                      )}
                    </div>

                    <div className="pt-1 sm:pt-5">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={manualDiscountToggle || halloweenDniDetected}
                          disabled={halloweenDniDetected}
                          onChange={(e) => setManualDiscountToggle(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-amber-500 rounded cursor-pointer"
                        />
                        <span className="text-xs text-neutral-200 leading-snug">
                          <span className="font-bold text-amber-300 flex items-center gap-1">
                            <Percent className="w-3.5 h-3.5" />
                            Aplicar 15% OFF (S/ 59.50)
                          </span>
                          <span className="text-[10px] text-neutral-400 block">
                            {halloweenDniDetected
                              ? 'Detectado automáticamente como atleta Halloween 5K'
                              : 'Descuento manual autorizado por organizador'}
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Payment Status, Kit Delivery & Summary Bar */}
              <div className="p-3.5 rounded-2xl bg-black border border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <span className="text-[10px] uppercase font-bold text-neutral-500 block">
                    Monto Oficial
                  </span>
                  <span className="font-bebas text-3xl text-amber-400 leading-none">
                    S/ {calculatedAmount.toFixed(2)}
                  </span>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                    Estado de Pago
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                    className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-3 py-2 text-white font-bold text-xs focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Verificado">✓ Verificado</option>
                    <option value="No Verificado">⏳ No Verificado</option>
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-2 cursor-pointer select-none bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2">
                    <input
                      type="checkbox"
                      checked={kitAlreadyDelivered}
                      onChange={(e) => setKitAlreadyDelivered(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <span className="text-xs text-neutral-200 font-bold flex items-center gap-1">
                      <PackageCheck className="w-3.5 h-3.5 text-emerald-400" />
                      Kit entregado
                    </span>
                  </label>
                </div>
              </div>

              {/* Optional Drive Uploads (never stored in Firestore) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="p-3 rounded-xl bg-neutral-950 border border-dashed border-neutral-700 hover:border-amber-500/70 flex items-center justify-between gap-2 cursor-pointer transition">
                  <div className="flex items-center gap-2 min-w-0">
                    <Camera className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs text-neutral-300 truncate">
                      {personalPhotoFileName || 'Foto personal (Opcional · Drive)'}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded bg-neutral-800 text-neutral-200 shrink-0">
                    {personalPhotoPreview ? '✓ Lista' : 'Subir'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileChange(e, 'photo')}
                  />
                </label>

                <label className="p-3 rounded-xl bg-neutral-950 border border-dashed border-neutral-700 hover:border-emerald-500/70 flex items-center justify-between gap-2 cursor-pointer transition">
                  <div className="flex items-center gap-2 min-w-0">
                    <Upload className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-xs text-neutral-300 truncate">
                      {voucherFileName || 'Voucher pago (Opcional · Drive)'}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded bg-neutral-800 text-neutral-200 shrink-0">
                    {voucherPreview ? '✓ Listo' : 'Subir'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileChange(e, 'voucher')}
                  />
                </label>
              </div>

              {/* Organizer Responsibility Checkbox */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-red-950/30 border border-red-500/30 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={organizerResponsibilityAccepted}
                  onChange={(e) => setOrganizerResponsibilityAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-red-500 rounded cursor-pointer shrink-0"
                />
                <span className="text-[11px] text-neutral-200 leading-relaxed">
                  <strong className="text-red-300 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Responsabilidad del Organizador:
                  </strong>{' '}
                  Registro manualmente a este atleta bajo responsabilidad de la organización. El
                  sistema generará su dorsal oficial en la nube para que pueda verificar su
                  inscripción normalmente en <strong>Mi Espacio</strong> con su DNI.
                </span>
              </label>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-neutral-800">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`px-6 py-2.5 rounded-xl text-white font-bebas text-lg uppercase tracking-wider cursor-pointer shadow-lg flex items-center gap-2 disabled:opacity-50 transition ${
                    isRioja
                      ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-950/50'
                      : 'bg-red-600 hover:bg-red-500 shadow-red-950/50'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{submitStage}</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>
                        Registrar en {isRioja ? 'Rioja' : 'Tarapoto'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
