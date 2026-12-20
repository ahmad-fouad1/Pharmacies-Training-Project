export const FALLBACK_AR_MESSAGE = 'حدث خطأ غير متوقع، حاول مرة أخرى.';

export const arabicErrorMessages: Readonly<Record<string, string>> = {
  // ---- Auth & session -------------------------------------------------
  UNAUTHORIZED: 'يجب تسجيل الدخول للمتابعة.',
  FORBIDDEN: 'ليست لديك صلاحية للوصول إلى هنا.',
  INVALID_CREDENTIALS: 'بيانات الدخول غير صحيحة.',
  ACCOUNT_NOT_ACTIVE: 'هذا الحساب غير مُفعَّل. تواصل مع المسؤول.',
  RATE_LIMITED: 'تم إجراء محاولات كثيرة جدًا. يُرجى الانتظار قليلًا ثم المحاولة مرة أخرى.',
  PASSWORD_MISMATCH: 'كلمتا المرور غير متطابقتين.',
  RESET_TOKEN_INVALID_OR_EXPIRED:
    'رابط إعادة تعيين كلمة المرور غير صالح أو منتهي الصلاحية أو تم استخدامه من قبل.',

  // ---- Students & users ------------------------------------------------
  STUDENT_NOT_FOUND: 'لم يتم العثور على المتدرّب.',
  USER_NOT_FOUND: 'لم يتم العثور على المستخدم.',
  USER_IS_ADMIN: 'لا يمكن تعديل حسابات المسؤولين من هذه الصفحة.',
  USER_ALREADY_ADMIN: 'هذا الحساب مسؤول بالفعل.',
  USER_NOT_ASSIGNABLE: 'يمكن تعيين المهام للمتدرّبين ومديري الفروع النشطين فقط.',
  INVALID_ROLE: 'يمكن تعديل البريد الإلكتروني لحسابات المتدرّبين فقط.',
  ADMIN_RESET_NOT_ALLOWED: 'يمكن إعادة تعيين كلمة المرور لحسابات المتدرّبين فقط.',
  EMAIL_IN_USE: 'هذا البريد الإلكتروني مسجَّل لحساب آخر.',
  ACCOUNT_ALREADY_ACTIVE: 'هذا الحساب مُفعَّل بالفعل.',
  ACCOUNT_ALREADY_INACTIVE: 'هذا الحساب معطَّل بالفعل.',

  // ---- Account requests ------------------------------------------------
  ACCOUNT_REQUEST_NOT_FOUND: 'لم يتم العثور على طلب إنشاء الحساب.',
  ACCOUNT_REQUEST_NOT_PENDING: 'لم يعد هذا الطلب قيد الانتظار، لذا لا يمكن الموافقة عليه.',
  ACCOUNT_ALREADY_EXISTS:
    'يوجد حساب بنفس رقم الهاتف، أو طلب تسجيل قيد الانتظار بنفس الرقم.',

  // ---- Assignments -----------------------------------------------------
  ASSIGNMENT_NOT_FOUND: 'لم يتم العثور على المهمّة.',
  ASSIGNMENT_ALREADY_EXISTS: 'توجد مهمّة سابقة بنفس الكورس لهذا المتدرّب.',
  ASSIGNMENT_NOT_STARTABLE: 'لا يمكن بدء المهمّة في حالتها الحالية.',
  ASSIGNMENT_NOT_IN_PROGRESS: 'لا يمكن إتمام هذا الإجراء إلا أثناء تنفيذ المهمّة.',
  SCHEDULE_LOCKED: 'لا يمكن تعديل جدول المهمّة بعد بدئها.',
  INVALID_STATUS_TRANSITION: 'لا يمكن تغيير حالة المهمّة على هذا النحو.',

  // ---- Courses & questions ----------------------------------------------
  COURSE_NOT_FOUND: 'لم يتم العثور على الكورس.',
  COURSE_NOT_AVAILABLE: 'هذا الكورس غير منشور ولا يمكن بدؤه بعد.',
  COURSE_NOT_DELETABLE:
    'لا يمكن حذف هذا الكورس لوجود عناصر مرتبطة به. يمكنك أرشفته بدلًا من ذلك.',
  COURSE_IN_LEARNING_PATH:
    'هذا الكورس مُعيَّن ضمن مسار تعليمي. عيِّن المسار التعليمي بدلًا من الكورس مباشرة.',
  QUESTION_NOT_FOUND: 'لم يتم العثور على السؤال في هذا الكورس.',
  QUESTION_NOT_AVAILABLE: 'هذا السؤال غير متاح في هذا الكورس.',
  QUESTION_NOT_DELETABLE:
    'لا يمكن حذف هذا السؤال لوجود إجابات سابقة من المتدرّبين. يمكنك إيقاف تفعيله بدلًا من ذلك.',
  QUESTION_ALREADY_ANSWERED:
    'لا يمكن تعديل هذا السؤال لوجود إجابات سابقة من المتدرّبين. أوقف تفعيله وأضف سؤالًا بديلًا.',
  INVALID_ANSWER: 'الإجابة المختارة لا تطابق أيًا من خيارات السؤال.',
  ANSWERS_LOCKED: 'تمت مراجعة تسليم هذا الكورس، لذا لا يمكن تعديل الإجابات.',

  // ---- Learning paths ----------------------------------------------------
  LEARNING_PATH_NOT_FOUND: 'لم يتم العثور على المسار التعليمي.',
  LEARNING_PATH_IN_USE:
    'لا يمكن حذف هذا المسار التعليمي لوجود متدرّبين مسجّلين فيه. أزل تعيينه منهم أولًا.',
  PATH_HAS_NO_COURSES: 'أضف كورسًا واحدًا على الأقل إلى هذا المسار التعليمي قبل تعيينه.',

  // ---- Submissions & attachments ------------------------------------------
  SUBMISSION_NOT_FOUND: 'لم يتم العثور على التسليم.',
  SUBMISSION_ALREADY_REVIEWED: 'تمت مراجعة هذا التسليم ولا يمكن تعديله.',
  VOICE_ALREADY_UPLOADED: 'يوجد تسجيل صوتي محفوظ لهذا التسليم — احذفه أولًا قبل رفع تسجيل آخر.',
  ATTACHMENT_NOT_FOUND: 'لم يتم العثور على المرفق في هذا التسليم.',
  ATTACHMENT_FILE_MISSING: 'ملف هذا المرفق غير موجود على الخادم.',
  ATTACHMENT_TOO_LARGE: 'حجم المرفقات يتجاوز الحد المسموح لكل تسليم.',
  INVALID_ATTACHMENT_CONTENT: 'صيغة الملف المرفق غير مدعومة.',
  ATTACHMENT_PREVIEW_FAILED: 'تعذّر تحميل هذا المرفق.',

  // ---- Reference data & filters ---------------------------------------------
  BRANCH_NOT_FOUND: 'لم يتم العثور على الفرع المحدد.',
  JOB_NOT_FOUND: 'لم يتم العثور على الوظيفة المحددة.',
  FILTER_NOT_FOUND: 'بعض قيم التصفية المحددة غير موجودة.',

  // ---- Generic request/infrastructure errors (middleware/error.ts) -------------
  NETWORK_ERROR: 'تعذّر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مرة أخرى.',
  VALIDATION_ERROR: 'بعض البيانات المُدخلة غير صحيحة. راجع الحقول وحاول مرة أخرى.',
  DUPLICATE_RESOURCE: 'يوجد عنصر آخر مسجَّل بنفس البيانات.',
  NOT_FOUND: 'لم يتم العثور على العنصر المطلوب.',
  REFERENCE_NOT_FOUND: 'أحد العناصر المرتبطة بالبيانات غير موجود.',
  INVALID_JSON: 'تعذّر قراءة بيانات الطلب.',
  PAYLOAD_TOO_LARGE: 'حجم الطلب يتجاوز الحد المسموح.',
  UNSUPPORTED_MEDIA_TYPE: 'يجب إرسال الطلب بصيغة JSON.',
  INTERNAL_ERROR: FALLBACK_AR_MESSAGE,
};

export function arabicMessageForCode(code: string): string {
  return Object.hasOwn(arabicErrorMessages, code) ? arabicErrorMessages[code] : FALLBACK_AR_MESSAGE;
}
