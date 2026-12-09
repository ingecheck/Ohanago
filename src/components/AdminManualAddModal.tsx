import React, { useState } from 'react';
import {
  X,
  UserPlus,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MapPin,
  Camera,
  Copy,
  Check,
  PackageCheck,
  Gift,
} from 'lucide-react';
import {
  RunnerRegistration,
  DocumentType,
  Gender,
} from '../types/race';
import { getStoredRegistrations, saveRegistrations } from '../data/initialRegistrations';
import {
  fetchRegistrationsFirestore,
  mergeRegistrationsLists,
  reserveNextSantaRunNumber,
  saveRegistrationFirestore,
  isRiojaRunner,
  isTarapotoRunner,
  isTarapotoNoShirtRunner,
  TARAPOTO_NO_SHIRT_VALUE,
  RiojaOfficialCategory,
  RIOJA_CATEGORIES,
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
  const [raceCategory, setRaceCategory] = useState<RiojaOfficialCategory>('5K Libre');

  // Datos personales
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [documentType, setDocumentType] = useState<DocumentType>('DNI');
  const [documentNumber, setDocumentNumber] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [age, setAge] = useState('25');
  const [gender, setGender] = useState<Gender>('Masculino');
  const [email, setEmail] = useState('');
  const [tShirtSize, setTShirtSize] = useState<string>('M');

  // Control operativo (sin cobro ni contabilización en caja)
  const [kitAlreadyDelivered, setKitAlreadyDelivered] = useState(false);
  const [organizerResponsibilityAccepted, setOrganizerResponsibilityAccepted] = useState(true);

  // Foto personal opcional para el marco (solo va a Google Drive, jamás a Firestore)
  const [personalPhotoPreview, setPersonalPhotoPreview] = useState<string | null>(null);
  const [personalPhotoFileName, setPersonalPhotoFileName] = useState('');

  // Estados de envío / resultado
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState('Registrando atleta...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdRunner, setCreatedRunner] = useState<RunnerRegistration | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const isRioja = edition === 'santa-run-rioja-2026';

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

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileHighQuality(file);
      setPersonalPhotoPreview(dataUrl);
      setPersonalPhotoFileName(file.name);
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
    const defaultCatAge =
      RIOJA_CATEGORIES.find((c) => c.id === raceCategory)?.defaultAge ?? 25;
    setAge(isRioja ? String(defaultCatAge) : '25');
    setEmail('');
    setKitAlreadyDelivered(false);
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

      // Registro manual sin costo / sin contabilización en caja, con TODOS los beneficios del evento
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
        age:
          Number(age) ||
          (isRioja
            ? RIOJA_CATEGORIES.find((c) => c.id === raceCategory)?.defaultAge ?? 25
            : 25),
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
        isManualEntry: true,
        paymentMethod: 'Registro Manual (Sin Costo)',
        paymentReference: 'Registro Manual Organizador',
        amountPaid: 0,
        hasPreviousDiscount: false,
        paymentStatus: 'Verificado',
        ...(isRioja ? {} : { turkeyRaffleTicket: `PAVO-${String(nextNum).padStart(4, '0')}` }),
        disclaimerAccepted: true,
        modality: 'Presencial',
        confirmedAtStart: kitAlreadyDelivered,
        ...(kitAlreadyDelivered ? { startCheckinTime: now, kitClaimed: true } : {}),
        finishedAtMeta: false,
        medalDelivered: false,
      };

      // 1. Subida opcional de foto personal EXCLUSIVAMENTE a Google Drive (0 imágenes en Firestore)
      if (personalPhotoPreview) {
        setSubmitStage('Subiendo foto personal a Google Drive...');
        try {
          const driveFields = await Promise.race([
            syncRunnerMediaViaAppsScript({
              ...newRunner,
              personalPhotoUrl: personalPhotoPreview,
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
          if (kitAlreadyDelivered) {
            await fetch('/api/runner/update', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                runnerId: newRunner.id,
                paymentStatus: 'Verificado',
                amountPaid: 0,
                confirmedAtStart: true,
                startCheckinTime: now,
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
        description: `${newRunner.firstName} ${newRunner.lastName} (${newRunner.id}) registrado manualmente sin cobro`,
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
        ? `🏃 Categoría: ${createdRunner.raceCategory || '5K Libre'}`
        : `${
            isTarapotoNoShirtRunner(createdRunner)
              ? '🎽 Modalidad: Sin Polo'
              : `👕 Talla de Polo: ${createdRunner.tShirtSize || 'M'}`
          } | 🦃 Ticket Pavo: ${createdRunner.turkeyRaffleTicket || '-'}`,
      `✅ Estado: Habilitado (Registro Oficial Organizador)`,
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
                Registro directo del organizador • Sin contabilización en caja • Todos los beneficios activos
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
            /* Success confirmation view (NO prices) */
            <div className="space-y-5 text-center py-2">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/20 border-2 border-emerald-500/60 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-emerald-950/90 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider mb-2">
                  ✓ Guardado en Cloud Firestore · No contabilizado en caja
                </span>
                <h4 className="font-bebas text-3xl sm:text-4xl text-white uppercase tracking-wide">
                  ¡Atleta Registrado con Éxito!
                </h4>
                <p className="text-xs text-neutral-300 max-w-md mx-auto mt-1">
                  El participante ya figura en la nómina oficial con todos los beneficios y puede
                  consultar su dorsal en <strong>Mi Espacio</strong> usando su DNI{' '}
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
                    Sede & Beneficio
                  </span>
                  <span className="font-bold text-white block">
                    {isRiojaRunner(createdRunner)
                      ? `Santa Run Rioja 2026 (${createdRunner.raceCategory || '5K Libre'})`
                      : isTarapotoNoShirtRunner(createdRunner)
                        ? 'Santa Run Tarapoto 2026 (Modalidad Sin Polo)'
                        : `Santa Run Tarapoto 2026 (Polo talla ${createdRunner.tShirtSize || 'M'})`}
                  </span>
                  <span className="text-[10px] text-emerald-400 font-mono">
                    Kit + Dorsal + Mi Espacio activos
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
                    Tipo de Alta
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-cyan-300 font-mono">
                    Registro Manual · Sin cobro
                  </span>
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
            /* Manual registration form (NO prices, FULL event benefits) */
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Zero-accounting info pill */}
              <div className="p-3 rounded-2xl bg-cyan-950/30 border border-cyan-500/35 text-xs text-cyan-100 flex items-start gap-2.5">
                <Gift className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Sin cobro ni contabilización en caja:</strong> este registro no suma a los
                  ingresos ni muestra precios, pero otorga al competidor{' '}
                  <strong>todos los beneficios oficiales</strong> (dorsal, kit,{' '}
                  {isRioja ? 'show infantil' : 'polo oficial + ticket del Sorteo del Pavo'} y
                  verificación normal en <strong>Mi Espacio</strong>).
                </p>
              </div>

              {/* Venue Selector (NO prices) */}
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
                      Master Ulala • Polo oficial + Medalla + Ticket Sorteo del Pavo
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
                        500m · 1K · 2K · 5K
                      </span>
                    </div>
                    <span className="text-[11px] text-neutral-400 block mt-0.5">
                      Sacha Runners • Infantes 500m, Kids Junior 1K, Kids Élite 2K y 5K Libre + Kit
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

              {/* Rioja Category Selector (NO prices) */}
              {isRioja && (
                <div>
                  <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1.5">
                    Categoría Santa Run Rioja *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {RIOJA_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setRaceCategory(cat.id);
                          setAge(String(cat.defaultAge));
                        }}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          raceCategory === cat.id
                            ? 'bg-emerald-950/60 border-emerald-400 text-white'
                            : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bebas text-xl uppercase leading-none">
                            {cat.title} · {cat.distance}
                          </span>
                        </div>
                        <div className="text-[11px] text-emerald-300 mt-1">
                          {cat.ageRange}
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
                    <option value="Carnet de Extranjería">CE</option>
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

              {/* T-shirt size (Tarapoto) & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!isRioja && (
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-neutral-400 mb-1">
                      Talla de Polo Oficial *
                    </label>
                    <select
                      value={tShirtSize}
                      onChange={(e) => setTShirtSize(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2.5 text-white font-bold text-sm focus:outline-none focus:border-red-500"
                    >
                      <option value={TARAPOTO_NO_SHIRT_VALUE}>Sin Polo (Sin prenda)</option>
                      <option value="Niños">Niños (Talla Infantil)</option>
                      <option value="XS">XS (Extra Small)</option>
                      <option value="S">S (Small)</option>
                      <option value="M">M (Medium)</option>
                      <option value="L">L (Large)</option>
                      <option value="XL">XL (Extra Large)</option>
                      <option value="XXL">XXL</option>
                    </select>
                  </div>
                )}

                <div className={isRioja ? 'sm:col-span-2' : ''}>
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

              {/* Operational row: Kit delivered + Optional personal photo for frame */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 hover:border-emerald-500/50 flex items-center gap-2.5 cursor-pointer select-none transition">
                  <input
                    type="checkbox"
                    checked={kitAlreadyDelivered}
                    onChange={(e) => setKitAlreadyDelivered(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                  />
                  <span className="text-xs text-neutral-200 font-bold flex items-center gap-1.5">
                    <PackageCheck className="w-4 h-4 text-emerald-400" />
                    Marcar kit como entregado
                  </span>
                </label>

                <label className="p-3 rounded-xl bg-neutral-950 border border-dashed border-neutral-700 hover:border-amber-500/70 flex items-center justify-between gap-2 cursor-pointer transition">
                  <div className="flex items-center gap-2 min-w-0">
                    <Camera className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs text-neutral-300 truncate">
                      {personalPhotoFileName || 'Foto para marco (Opcional · Drive)'}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded bg-neutral-800 text-neutral-200 shrink-0">
                    {personalPhotoPreview ? '✓ Lista' : 'Subir'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoChange}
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
                  Registro manualmente a este competidor sin contabilización económica. Recibirá su
                  dorsal oficial, {isRioja ? 'su kit completo' : 'su polo y ticket del Sorteo del Pavo'} y
                  acceso inmediato en <strong>Mi Espacio</strong> con su DNI.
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
