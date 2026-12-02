import { RunnerRegistration } from '../types/race';
import {
  isRiojaRunner,
  isTarapotoRunner,
  isManualOrganizerRunner,
  normalizeRiojaCategory,
  getRiojaCategoryPrice,
} from '../utils/checkinManager';
import * as XLSX from 'xlsx';

function buildTarapotoSheet(registrations: RunnerRegistration[]): XLSX.WorkSheet {
  const tarapotoList = registrations.filter((r) => isTarapotoRunner(r));
  const tarapotoData = [
    [
      'ID Corredor (Tarapoto)',
      'N° Inscripción',
      'Nombres',
      'Apellidos',
      'DNI',
      'WhatsApp',
      'Email',
      'Talla Polo',
      'Monto Pagado',
      'Desc. 15%',
      'Código Promocional',
      'Ticket Sorteo Pavo',
      'Voucher / Constancia',
      'Foto Personal (Marco)',
      'Carpeta Drive Sync',
      'Estado Kit',
      'Check-in QR Partida',
      'Hora Check-in',
      'Fecha Registro',
      'Método Pago',
      'Estado de Pago',
    ],
    ...tarapotoList.map((r) => {
      const isManual = isManualOrganizerRunner(r);
      const promo = isManual ? '' : (r.promoCode || '').trim().toUpperCase();
      const hasDiscount = !isManual && Boolean(r.hasPreviousDiscount || promo);
      return [
        r.id.startsWith('SR-') ? r.id : `SR-2026-${String(r.registrationNumber || 1).padStart(4, '0')}`,
        `#${String(r.registrationNumber || 1).padStart(4, '0')}`,
        r.firstName,
        r.lastName,
        r.documentNumber,
        r.whatsapp,
        r.email || '',
        r.tShirtSize || 'M',
        isManual
          ? 'Sin costo (Manual)'
          : r.amountPaid
            ? `S/ ${Number(r.amountPaid).toFixed(2)}`
            : hasDiscount
              ? 'S/ 59.50'
              : 'S/ 70.00',
        isManual
          ? 'Registro Manual Organizador'
          : promo
            ? `SÍ (Promo: ${promo})`
            : r.hasPreviousDiscount
              ? 'SÍ (15% Ohana)'
              : 'Tarifa Normal',
        promo || '-',
        r.turkeyRaffleTicket || `PAVO-${String(r.registrationNumber || 1).padStart(4, '0')}`,
        r.driveVoucherFileId || r.driveVoucherUrl || r.voucherUrl || r.paymentProofImage ? 'SÍ (Drive)' : 'PENDIENTE',
        r.drivePhotoFileId || r.drivePhotoUrl || r.personalPhotoUrl ? 'SÍ (Drive)' : 'PENDIENTE',
        r.driveVoucherFileId || r.drivePhotoFileId ? 'Respaldado en Drive' : 'Sin archivos',
        r.kitClaimed || r.confirmedAtStart ? 'ENTREGADO' : 'PENDIENTE',
        r.confirmedAtStart ? 'CONFIRMADO' : 'NO REGISTRADO',
        r.startCheckinTime || '-',
        r.createdAt ? new Date(r.createdAt).toLocaleString('es-PE') : '-',
        isManual ? 'Registro Manual' : r.paymentMethod || 'Yape',
        r.paymentStatus || 'No Verificado',
      ];
    }),
  ];

  const wsTarapoto = XLSX.utils.aoa_to_sheet(tarapotoData);
  wsTarapoto['!cols'] = [
    { wch: 22 }, { wch: 15 }, { wch: 20 }, { wch: 20 },
    { wch: 14 }, { wch: 15 }, { wch: 25 }, { wch: 12 },
    { wch: 14 }, { wch: 16 }, { wch: 20 }, { wch: 20 },
    { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 14 },
    { wch: 18 }, { wch: 16 }, { wch: 22 }, { wch: 14 }, { wch: 24 },
  ];
  return wsTarapoto;
}

function buildRiojaSheet(registrations: RunnerRegistration[]): XLSX.WorkSheet {
  const riojaList = registrations.filter((r) => isRiojaRunner(r));
  const riojaData = [
    [
      'ID Corredor (Rioja)',
      'N° Inscripción',
      'Categoría',
      'Nombres',
      'Apellidos',
      'DNI',
      'WhatsApp',
      'Edad',
      'Monto Pagado',
      'Código Promocional',
      'Voucher / Constancia',
      'Foto Personal',
      'Estado Kit',
      'Check-in QR',
      'Fecha Registro',
      'Estado de Pago',
    ],
    ...riojaList.map((r) => [
      r.id,
      `#${String(r.registrationNumber || 1).padStart(4, '0')}`,
      normalizeRiojaCategory(r.raceCategory),
      r.firstName,
      r.lastName,
      r.documentNumber,
      r.whatsapp,
      r.age || '',
      isManualOrganizerRunner(r)
        ? 'Sin costo (Manual)'
        : r.amountPaid
          ? `S/ ${Number(r.amountPaid).toFixed(2)}`
          : `S/ ${getRiojaCategoryPrice(r.raceCategory).toFixed(2)}`,
      (r.promoCode || '').trim().toUpperCase() || '-',
      r.driveVoucherFileId || r.driveVoucherUrl || r.voucherUrl || r.paymentProofImage ? 'SÍ (Drive)' : 'PENDIENTE',
      r.drivePhotoFileId || r.drivePhotoUrl || r.personalPhotoUrl ? 'SÍ (Drive)' : 'PENDIENTE',
      r.kitClaimed || r.confirmedAtStart ? 'ENTREGADO' : 'PENDIENTE',
      r.confirmedAtStart ? 'CONFIRMADO' : 'NO REGISTRADO',
      r.createdAt ? new Date(r.createdAt).toLocaleString('es-PE') : '-',
      r.paymentStatus || 'No Verificado',
    ]),
  ];

  const wsRioja = XLSX.utils.aoa_to_sheet(riojaData);
  wsRioja['!cols'] = [
    { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 20 },
    { wch: 20 }, { wch: 14 }, { wch: 15 }, { wch: 8 },
    { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 18 },
    { wch: 14 }, { wch: 16 }, { wch: 22 }, { wch: 20 },
  ];
  return wsRioja;
}

/**
 * Exports ONLY Santa Run Tarapoto 2026 participants into a dedicated Excel (.xlsx) file.
 */
export function exportTarapotoXLSX(registrations: RunnerRegistration[]): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildTarapotoSheet(registrations), 'Santa Run Tarapoto 2026');
  XLSX.writeFile(wb, `SantaRun_Tarapoto_2026_Participantes_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Exports ONLY Santa Run Rioja 2026 participants into a dedicated Excel (.xlsx) file.
 */
export function exportRiojaXLSX(registrations: RunnerRegistration[]): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildRiojaSheet(registrations), 'Santa Run Rioja 2026');
  XLSX.writeFile(wb, `SantaRun_Rioja_2026_Participantes_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Generates an authentic Microsoft Excel (.xlsx) workbook directly in the browser
 * with separate formatted sheets for Santa Run Tarapoto, Santa Run Rioja, and Halloween 5K.
 */
export function exportToNativeXLSX(registrations: RunnerRegistration[]): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildTarapotoSheet(registrations), 'Santa Run Tarapoto 2026');
  XLSX.utils.book_append_sheet(wb, buildRiojaSheet(registrations), 'Santa Run Rioja 2026');

  const halloweenList = registrations.filter((r) => !isTarapotoRunner(r) && !isRiojaRunner(r));
  const halloweenData = [
    [
      'ID Atleta',
      'N° Dorsal',
      'Nombres',
      'Apellidos',
      'DNI',
      'WhatsApp',
      'Email',
      'Modalidad',
      'Estado Kit Inicial',
      'Check-in QR Partida',
      'Hora Check-in',
      'Cruzó Meta',
      'Medalla Entregada',
      'Fecha Registro',
    ],
    ...halloweenList.map((r) => [
      r.id,
      `#${String(r.registrationNumber || r.bibNumber || '').padStart(3, '0')}`,
      r.firstName,
      r.lastName,
      r.documentNumber,
      r.whatsapp,
      r.email || '',
      r.modality || 'Presencial',
      r.confirmedAtStart ? 'ENTREGADO' : 'NO ENTREGADO',
      r.confirmedAtStart ? 'CONFIRMADO' : 'PENDIENTE',
      r.startCheckinTime || '-',
      r.finishedAtMeta ? 'SÍ' : 'NO',
      r.medalDelivered ? 'SÍ' : 'NO',
      r.createdAt ? new Date(r.createdAt).toLocaleString('es-PE') : '-',
    ]),
  ];

  const wsHalloween = XLSX.utils.aoa_to_sheet(halloweenData);
  wsHalloween['!cols'] = [
    { wch: 18 }, { wch: 12 }, { wch: 20 }, { wch: 20 },
    { wch: 14 }, { wch: 15 }, { wch: 25 }, { wch: 15 },
    { wch: 18 }, { wch: 20 }, { wch: 16 }, { wch: 14 },
    { wch: 18 }, { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsHalloween, 'Halloween 5K (Auditoría)');

  XLSX.writeFile(wb, `OHANA_GO_Consolidado_TodasLasSedes_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
